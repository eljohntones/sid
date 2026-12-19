// Emulación del Amstrad CPC: procesador Z80 y chip de sonido AY (vendor/cpc, compilado
// desde tools/cpc). Habla el mismo idioma que worker.js para que el reproductor no
// note la diferencia: load, render, seek y wav.
import crear from "./vendor/cpc/cpc.js";

// El motor se carga de forma asíncrona: los mensajes esperan en la cola hasta que está listo
// (con un «await» al principio del archivo se perderían los que llegan mientras tanto).
const listo = crear();
let M = null;
let gen = 0, rate = 0, tema = 0, silencios = [false, false, false], buf = 0, bufN = 0;
let cola = Promise.resolve();

function mascara() { return (silencios[0] ? 1 : 0) | (silencios[1] ? 2 : 0) | (silencios[2] ? 4 : 0); }
function cargar(msg) {
  rate = msg.rate || 44100; tema = msg.tema || 0;
  if (msg.silencios) silencios = msg.silencios;
  M._cpc_configurar(rate);
  const b = new Uint8Array(msg.bytes), p = M._malloc(b.length); M.HEAPU8.set(b, p);
  const r = msg.tipo === "reg" ? M._cpc_cargar_frames(p, b.length) : M._cpc_cargar_bin(p, b.length);
  M._free(p);
  if (r < 0) throw new Error("esta música no se puede cargar");
  M._cpc_silenciar(mascara());
  if (M._cpc_empezar(tema, Math.round((msg.desde || 0) * 50)) < 0) throw new Error("esta música no arranca");
}
function generar(n) {
  if (bufN < n) { if (buf) M._free(buf); buf = M._malloc(n * 4); bufN = n; }
  const hechas = M._cpc_generar(buf, n);
  return M.HEAP16.slice(buf >> 1, (buf >> 1) + hechas * 2);
}
function registros() { const p = M._cpc_registros(); return Array.from(M.HEAPU8.subarray(p, p + 14)); }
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
    gen = msg.gen; cargar(msg);
    postMessage({ t: "info", gen, songs: msg.songs || 1, startSong: 1, song: msg.song || 0, textos: msg.textos || [],
      modelos: [], md5: null, canales: 2, rate, motor: "ayumi", formato: "CPC" });
  } else if (msg.t === "render") {
    if (msg.gen !== gen) return;
    // Fotograma a fotograma, con los registros de cada uno (para «¿Cómo está hecho?»).
    const t0 = performance.now(), paso = Math.max(1, Math.round(rate / 50)), trozos = [], regsF = [];
    let hechos = 0;
    while (hechos < msg.frames) {
      const t = generar(Math.min(paso, msg.frames - hechos)); if (!t.length) break;
      trozos.push(t); hechos += t.length / 2; regsF.push(registros());
    }
    const pcm = new Int16Array(hechos * 2); let o = 0; for (const t of trozos) { pcm.set(t, o); o += t.length; }
    postMessage({ t: "pcm", gen, pcm, regs: regsF[regsF.length - 1] || registros(), regsF, ms: performance.now() - t0 }, [pcm.buffer]);
  } else if (msg.t === "seek") {
    gen = msg.gen;
    if (msg.silencios) silencios = msg.silencios;
    M._cpc_silenciar(mascara());
    M._cpc_empezar(tema, Math.round(msg.s * 50));
    postMessage({ t: "seeked", gen, s: msg.s });
  } else if (msg.t === "wav") {
    silencios = msg.silencios || silencios; cargar(msg);
    const r = rate, total = Math.ceil(msg.segundos * r), partes = [];
    let hecho = 0;
    while (hecho < total) {
      const p = generar(Math.min(r, total - hecho)); if (!p.length) break;
      partes.push(p); hecho += p.length / 2;
      postMessage({ t: "progreso", f: hecho / total });
    }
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
