// Emulación del C64 y del chip SID (libsidplayfp compilado a WebAssembly).
// Corre aparte para que la interfaz no se atasque mientras se genera el sonido.
// Un segundo worker igual se usa para exportar WAV sin cortar lo que suena.
import { SidAudioEngine } from "./vendor/libsidplayfp/index.js";

let engine = null, motor = null, rate = 0, gen = 0;
let silencios = [false, false, false], filtro = null;
let cola = Promise.resolve();

async function preparar(m, r) {
  if (engine && motor === m && rate === r) return;
  if (engine) { try { engine.dispose(); } catch (e) {} }
  engine = new SidAudioEngine({ engine: m, sampleRate: r, stereo: true });
  motor = m; rate = r;
}
// Voces silenciadas y curva del filtro: se vuelven a aplicar tras cada carga o salto.
function aplicarAjustes() {
  if (!engine) return;
  let n = 1; try { n = engine.getInstalledSids() || 1; } catch (e) {}
  for (let s = 0; s < n; s++) for (let v = 0; v < 3; v++) { try { engine.mute(s, v, !!silencios[v]); } catch (e) {} }
  if (filtro && motor === "residfp") { try { engine.setFilterConfig(filtro); } catch (e) {} }
}
async function cargar(msg) {
  await preparar(msg.motor, msg.rate || 44100);
  await engine.loadSidBuffer(new Uint8Array(msg.bytes), msg.song);
  await engine.setEmulationConfig(msg.modelo === "auto" ? { forceSidModel: false } : { sidModel: msg.modelo, forceSidModel: true });
  aplicarAjustes();
  if (msg.desde > 0) { await engine.seekSeconds(msg.desde); aplicarAjustes(); }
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
  if (msg.t === "load") {
    gen = msg.gen;
    if (msg.silencios) silencios = msg.silencios;
    if ("filtro" in msg) filtro = msg.filtro;
    await cargar(msg);
    const info = engine.getTuneInfo() || {};
    let ei = null; try { ei = engine.getEngineInfo(); } catch (e) {}
    postMessage({
      t: "info", gen,
      songs: info.songs || 1, startSong: info.startSong || 1, song: msg.song,
      textos: info.infoStrings || [], modelos: info.sidModels || [],
      md5: engine.getTuneMd5(), canales: engine.getChannels(), rate: engine.getSampleRate(),
      motor: ei ? ei.builder : msg.motor, formato: info.format || ""
    });
  } else if (msg.t === "render") {
    if (msg.gen !== gen || !engine) return;
    const t0 = performance.now();
    // Se genera fotograma a fotograma (1/50 s) para guardar los registros de cada uno:
    // con ellos, «¿Cómo está hecho?» reconoce arpegios, vibratos o batería.
    const paso = Math.max(1, Math.round(rate / 50)), trozos = [], regsF = [];
    let hechos = 0;
    while (hechos < msg.frames) {
      const n = Math.min(paso, msg.frames - hechos);
      const t = await engine.renderFrames(n);
      if (msg.gen !== gen) return;
      trozos.push(t); hechos += t.length / 2;
      try { regsF.push(Array.from(engine.getSidStatus(0)).slice(0, 25)); } catch (e) {}
      if (!t.length) break;
    }
    const pcm = new Int16Array(trozos.reduce((a, t) => a + t.length, 0)); let o = 0; for (const t of trozos) { pcm.set(t, o); o += t.length; }
    const regs = regsF.length ? regsF[regsF.length - 1] : null;
    postMessage({ t: "pcm", gen, pcm, regs, regsF, ms: performance.now() - t0 }, [pcm.buffer]);
  } else if (msg.t === "seek") {
    gen = msg.gen;
    if (msg.silencios) silencios = msg.silencios;
    if ("filtro" in msg) filtro = msg.filtro;
    if (!engine) return;
    await engine.seekSeconds(msg.s);
    aplicarAjustes();
    postMessage({ t: "seeked", gen, s: msg.s });
  } else if (msg.t === "wav") {
    silencios = msg.silencios || silencios; filtro = msg.filtro || null;
    await cargar(msg);
    const r = engine.getSampleRate(), total = Math.ceil(msg.segundos * r * 2);
    const pcm = await engine.renderSeconds(msg.segundos, undefined, (n) => postMessage({ t: "progreso", f: Math.min(1, n / total) }));
    const b = wav(pcm, r);
    postMessage({ t: "wav", buf: b }, [b]);
  }
}

onmessage = (ev) => {
  const msg = ev.data;
  // Una orden nueva de cargar o saltar invalida lo que estuviera pendiente.
  if (msg.t === "load" || msg.t === "seek") gen = msg.gen;
  cola = cola.then(() => atender(msg)).catch((e) => {
    postMessage({ t: "error", gen: msg.gen, op: msg.t, msg: String(e && e.message || e) });
  });
};
