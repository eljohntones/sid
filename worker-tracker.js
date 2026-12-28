// Sonido de «Componer»: el motor de chips (vendor/tracker, compilado desde tools/tracker) y el
// secuenciador. Genera el audio a trozos pequeños, a petición de la salida de audio
// (tracker/salida.js), para que las notas que se tocan a mano suenen enseguida.
import crear from "./vendor/tracker/motor.js";
import { Secuenciador, CODIGO_MAQUINA, hzDe, migrar } from "./tracker/secuenciador.js";

const listo = crear();
let M = null, seq = null, cancion = null, rate = 44100, maq = null;
let porTick = 882, falta = 0, acum = 0, buf = 0, bufN = 0, osc = false, numVoces = 3;
let cola = Promise.resolve();

function configurar(c) {
  migrar(c);
  const clave = c.maquina + ":" + (c.variante || 0);
  if (clave !== maq) {
    numVoces = M._motor_configurar(CODIGO_MAQUINA[c.maquina], rate, c.variante || 0);
    maq = clave;
    seq = new Secuenciador((r, v) => M._motor_reg(r, v));
    seq.cargar(c); seq.reiniciar();
    falta = 0;
  } else seq.cargar(c);
  seq.silenciar(c.silencios || 0);
  porTick = rate / hzDe(c);
  cancion = c;
}

// Genera n fotogramas estéreo. Devuelve el audio, la posición al empezar y, si hace falta, las voces.
function generar(n) {
  if (bufN < n) { if (buf) M._free(buf); buf = M._malloc(n * 4); bufN = n; }
  const l = new Float32Array(n), r = new Float32Array(n);
  const voces = osc ? Array.from({ length: numVoces }, () => new Int16Array(n)) : null;
  const info = { o: seq.o, f: seq.fila, tocando: seq.tocando && !seq.fin };
  let hecho = 0;
  while (hecho < n) {
    if (falta <= 0) { seq.paso(); acum += porTick; falta = Math.floor(acum); acum -= falta; }
    const k = Math.min(falta, n - hecho);
    M._motor_generar(buf, k);
    const h = M.HEAP16, b = buf >> 1;
    for (let i = 0; i < k; i++) { l[hecho + i] = h[b + i * 2] / 32768; r[hecho + i] = h[b + i * 2 + 1] / 32768; }
    if (voces) { const pv = M._motor_voces() >> 1; for (let v = 0; v < numVoces; v++) voces[v].set(h.subarray(pv + v * k, pv + (v + 1) * k), hecho); }
    hecho += k; falta -= k;
  }
  if (seq.fin && info.tocando) seq.tocando = false;
  return { l, r, info, voces };
}

function wav(pcm, rr) {
  const datos = pcm.length * 2, b = new ArrayBuffer(44 + datos), v = new DataView(b);
  const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, "RIFF"); v.setUint32(4, 36 + datos, true); txt(8, "WAVE"); txt(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rr, true);
  v.setUint32(28, rr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); txt(36, "data"); v.setUint32(40, datos, true);
  new Int16Array(b, 44).set(pcm);
  return b;
}

async function atender(msg) {
  if (!M) M = await listo;
  switch (msg.t) {
    case "inicio":
      rate = msg.rate; maq = null;
      if (msg.puerto) msg.puerto.onmessage = (e) => {
        if (e.data.t !== "pide") return;
        // Mientras el motor arranca, silencio: la salida de audio no se queda esperando.
        const g = seq ? generar(e.data.n) : { l: new Float32Array(e.data.n), r: new Float32Array(e.data.n), info: { o: -1, f: -1, tocando: false } };
        const trans = [g.l.buffer, g.r.buffer];
        if (g.voces) g.voces.forEach((x) => trans.push(x.buffer));
        msg.puerto.postMessage(g, trans);
      };
      break;
    case "cancion": configurar(msg.c); break;
    case "tocar": seq.tocar(msg.desde, msg.modo); break;
    case "parar": seq.parar(); break;
    case "previa": seq.previa(msg.voz, msg.n, msg.i, msg.v ?? 15); break;
    case "soltar": seq.soltarPrevia(msg.voz); break;
    case "silenciar": seq.silenciar(msg.m); break;
    case "osciloscopio":
      osc = !!msg.on; M._motor_osciloscopio(osc ? 1 : 0); if (seq) seq.reescribir(); break;
    case "wav": {
      // Exportar: una vuelta a la canción y su cola (segundo y medio; en los jingles, casi nada).
      rate = msg.rate || 44100; maq = null; configurar(msg.c);
      seq.tocar({ o: 0, f: 0 }, "una");
      const partes = []; let total = 0, corto = msg.c.jingle && msg.segundos <= 12, colaS = corto ? 0.1 : 1.5, colaFin = Math.round(rate * colaS), seg = 0;
      const esperado = msg.segundos * rate;
      while (colaFin > 0) {
        const g = generar(4096), p = new Int16Array(8192);
        for (let i = 0; i < 4096; i++) { p[i * 2] = Math.max(-32768, Math.min(32767, g.l[i] * 32768)); p[i * 2 + 1] = Math.max(-32768, Math.min(32767, g.r[i] * 32768)); }
        partes.push(p); total += 4096;
        if (seq.fin || !seq.tocando) colaFin -= 4096;
        if (++seg % 20 === 0) postMessage({ t: "progreso", f: Math.min(1, total / (esperado + rate * colaS)) });
        if (total > rate * 60 * 20) break;
      }
      const pcm = new Int16Array(total * 2); let o = 0; for (const p of partes) { pcm.set(p, o); o += p.length; }
      // El jingle acaba justo: un fundido muy corto evita el chasquido del corte.
      if (corto) { const n = Math.min(total, Math.round(rate * 0.12)); for (let i = 0; i < n; i++) { const k = i / n, j = (total - 1 - i) * 2; pcm[j] *= k; pcm[j + 1] *= k; } }
      const b = wav(pcm, rate);
      postMessage({ t: "wav", buf: b }, [b]);
      break;
    }
  }
}
onmessage = (ev) => {
  const msg = ev.data;
  cola = cola.then(() => atender(msg)).catch((e) => postMessage({ t: "error", op: msg.t, msg: String(e && e.message || e) }));
};
