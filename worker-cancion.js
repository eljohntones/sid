// Tus canciones de Componer en el reproductor. Habla el mismo idioma que worker.js y
// worker-cpc.js (load, render, seek y wav), con el motor y el secuenciador de Componer.
import crear from "./vendor/tracker/motor.js";
import { Secuenciador, CODIGO_MAQUINA, hzDe, migrar, duracion } from "./tracker/secuenciador.js";
import { VOCES } from "./tracker/instrumentos.js";

const listo = crear();
let M = null, seq = null, c = null, gen = 0, rate = 44100, porTick = 882, acum = 0, falta = 0, buf = 0, bufN = 0;
let silencios = [false, false, false, false];
let cola = Promise.resolve();

const mascara = () => silencios.reduce((m, s, i) => m | (s ? 1 << i : 0), 0);
function cargar(msg, desde) {
  c = migrar(msg.cancion); rate = msg.rate || 44100;
  if (msg.silencios) silencios = msg.silencios;
  M._motor_osciloscopio(0);
  M._motor_configurar(CODIGO_MAQUINA[c.maquina], rate, c.variante || 0);
  seq = new Secuenciador((r, v) => M._motor_reg(r, v));
  seq.cargar(c); seq.reiniciar(); seq.silenciar(mascara());
  porTick = rate / hzDe(c); acum = 0; falta = 0;
  seq.tocar({ o: 0, f: 0 }, "una");
  // Saltar: el secuenciador avanza sin generar sonido hasta el momento pedido.
  const ticks = Math.round((desde || 0) * hzDe(c));
  for (let i = 0; i < ticks && !seq.fin; i++) seq.paso();
}
function generar(n) {
  if (bufN < n) { if (buf) M._free(buf); buf = M._malloc(n * 4); bufN = n; }
  const out = new Int16Array(n * 2), regsF = [];
  let hecho = 0;
  while (hecho < n) {
    if (falta <= 0) { seq.paso(); regsF.push(estado()); acum += porTick; falta = Math.floor(acum); acum -= falta; }
    const k = Math.min(falta, n - hecho);
    M._motor_generar(buf, k);
    out.set(M.HEAP16.subarray(buf >> 1, (buf >> 1) + k * 2), hecho * 2);
    hecho += k; falta -= k;
  }
  return { pcm: out, regsF };
}
// Qué hace cada voz: nota, instrumento y efectos (el reproductor lo enseña en el panel de voces).
function estado() {
  return {
    mia: true, maquina: c.maquina,
    voces: seq.v.map((x, i) => ({
      voz: VOCES[c.maquina][i], suena: x.activa && x.suelta < 0, nota: x.activa ? Math.round(x.tono) : null,
      inst: x.inst ? x.inst.nombre : null, bateria: !!(x.inst && x.inst.tipo === "bateria"),
      arp: !!x.arp || !!(x.inst && x.inst.tono && x.inst.tono.b != null && !x.inst.tono.abs), vib: !!(x.vib || (x.inst && x.inst.vib)), desliza: x.tono !== x.objetivo || !!x.desliza,
    })),
  };
}
function wav(pcm, r) {
  const datos = pcm.length * 2, b = new ArrayBuffer(44 + datos), v = new DataView(b);
  const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, "RIFF"); v.setUint32(4, 36 + datos, true); txt(8, "WAVE"); txt(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, r, true);
  v.setUint32(28, r * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); txt(36, "data"); v.setUint32(40, datos, true);
  new Int16Array(b, 44).set(pcm);
  return b;
}

async function atender(msg) {
  if (!M) M = await listo;
  if (msg.t === "load") {
    gen = msg.gen; cargar(msg, msg.desde);
    postMessage({ t: "info", gen, songs: 1, startSong: 1, song: 0, textos: [c.titulo || "Sin título", c.autor || "", ""], modelos: [], md5: null,
      canales: 2, rate, motor: "componer", formato: "Componer", duracion: duracion(c) + 1.5 });
  } else if (msg.t === "render") {
    if (msg.gen !== gen || !seq) return;
    const t0 = performance.now(), { pcm, regsF } = generar(msg.frames);
    postMessage({ t: "pcm", gen, pcm, regs: regsF[regsF.length - 1] || estado(), regsF, ms: performance.now() - t0 }, [pcm.buffer]);
  } else if (msg.t === "seek") {
    gen = msg.gen;
    if (msg.silencios) silencios = msg.silencios;
    if (c) cargar({ cancion: c, rate, silencios }, msg.s);
    postMessage({ t: "seeked", gen, s: msg.s });
  } else if (msg.t === "wav") {
    cargar(msg, 0);
    const r = rate, total = Math.ceil(msg.segundos * r), partes = [];
    let hecho = 0;
    while (hecho < total) { const { pcm } = generar(Math.min(r, total - hecho)); partes.push(pcm); hecho += pcm.length / 2; postMessage({ t: "progreso", f: hecho / total }); }
    const pcm = new Int16Array(hecho * 2); let o = 0; for (const p of partes) { pcm.set(p, o); o += p.length; }
    const b = wav(pcm, r);
    postMessage({ t: "wav", buf: b }, [b]);
  }
}
onmessage = (ev) => {
  const msg = ev.data;
  if (msg.t === "load" || msg.t === "seek") gen = msg.gen;
  cola = cola.then(() => atender(msg)).catch((e) => postMessage({ t: "error", gen: msg.gen, op: msg.t, msg: String(e && e.message || e) }));
};
