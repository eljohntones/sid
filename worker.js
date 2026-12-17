// Emulación del C64 y del chip SID (libsidplayfp compilado a WebAssembly).
// Corre aparte para que la interfaz no se atasque mientras se genera el sonido.
import { SidAudioEngine } from "./vendor/libsidplayfp/index.js";

const RATE = 44100;
let engine = null, motor = null, gen = 0;
let cola = Promise.resolve();

async function preparar(m) {
  if (engine && motor === m) return;
  if (engine) { try { engine.dispose(); } catch (e) {} }
  engine = new SidAudioEngine({ engine: m, sampleRate: RATE, stereo: true });
  motor = m;
}

async function atender(msg) {
  if (msg.t === "load") {
    gen = msg.gen;
    await preparar(msg.motor);
    await engine.loadSidBuffer(new Uint8Array(msg.bytes), msg.song);
    await engine.setEmulationConfig(msg.modelo === "auto"
      ? { forceSidModel: false }
      : { sidModel: msg.modelo, forceSidModel: true });
    if (msg.desde > 0) await engine.seekSeconds(msg.desde);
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
    const pcm = await engine.renderFrames(msg.frames);
    if (msg.gen !== gen) return;
    postMessage({ t: "pcm", gen, pcm, ms: performance.now() - t0 }, [pcm.buffer]);
  } else if (msg.t === "seek") {
    gen = msg.gen;
    if (!engine) return;
    await engine.seekSeconds(msg.s);
    postMessage({ t: "seeked", gen, s: msg.s });
  }
}

onmessage = (ev) => {
  const msg = ev.data;
  // Una orden nueva de cargar o saltar invalida lo que estuviera pendiente.
  if (msg.t === "load" || msg.t === "seek") gen = msg.gen;
  cola = cola.then(() => atender(msg)).catch((e) => {
    postMessage({ t: "error", gen: msg.gen, msg: String(e && e.message || e) });
  });
};
