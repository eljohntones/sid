// «Componer»: modo guiado del tracker. La canción se guarda en el formato del secuenciador
// (tracker/secuenciador.js); esta página solo la dibuja y la edita como una rejilla de notas.
import { MAQUINAS, ACORDES, VIB_NIVEL, DES_NIVEL, NOMBRES, nombreNota, duracion, migrar, tieneNota, esEvento, fxDe, hzDe } from "./tracker/secuenciador.js";
import { FABRICA, EXPLICA, VOCES, VARIANTES, sirveParaVoz, copia, bloqueVacio, nuevaCancion, PLANTILLAS, ESCALAS, SIERRA_GB, SENO_GB, CUADRADA_GB } from "./tracker/instrumentos.js";
import { TRIANGULO } from "./tracker/secuenciador.js";
import { iniciarTracker } from "./componer-tracker.js";
import { generar, ESTILOS, SONIDOS } from "./tracker/generador.js";
import { descomprimir, desdeCompartido, enlaceCancion, CLAVE, ACTUAL } from "./tracker/compartir.js";

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...hijos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v; else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  for (const h of hijos.flat()) if (h != null) e.append(h);
  return e;
};
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const CW = 26, RH = 14, RHB = 30, NMIN = 12, NMAX = 95;
const anchoTeclas = () => (modoVoz() === "bateria" ? 118 : 58);
const COLORES = ["#8f86ff", "#ff9f6b", "#6be0c8", "#ffd166", "#ff7a90", "#9bd35a", "#c38bff", "#5fb8ff", "#f6a5d1", "#d0c27a", "#7ae07a", "#ffb35c", "#8fd8ff", "#e889ff", "#b5b0ff", "#ffcf8f", "#92f0a8"];
const NOMBRE_MAQ = { sid: "Commodore 64", ay: "Amstrad CPC / ZX Spectrum", gb: "Game Boy" };

let C = null;                    // canción abierta
let ordenSel = 0, vozSel = 0, sel = null, cursor = 0, octava = 4;
let historia = [], futuro = [];
let pos = { o: -1, f: -1, tocando: false };
let ultimasVoces = null;

// ---------- Guardado en el navegador ----------
function todas() { try { return JSON.parse(localStorage.getItem(CLAVE) || "{}"); } catch (e) { return {}; } }
function guardarTodas(t) { try { localStorage.setItem(CLAVE, JSON.stringify(t)); return true; } catch (e) { aviso("No queda sitio para guardar en este navegador."); return false; } }
let tGuardar = null, ultimoGuardado = 0;
function guardar(ahora) {
  clearTimeout(tGuardar);
  const hacer = () => {
    C.cambiada = Date.now();
    const t = todas(); t[C.id] = C; guardarTodas(t);
    localStorage.setItem(ACTUAL, C.id);
    ultimoGuardado = Date.now(); pintarGuardado();
    sync.subir(C.id);
  };
  if (ahora) hacer(); else tGuardar = setTimeout(hacer, 500);
}

// ---------- Audio ----------
let ctx = null, nodo = null, worker = null, listoAudio = null, ultimaActividad = 0;
async function audio() {
  ultimaActividad = Date.now();
  if (!listoAudio) listoAudio = (async () => {
    ctx = new AudioContext({ latencyHint: "interactive" });
    await ctx.audioWorklet.addModule("tracker/salida.js");
    nodo = new AudioWorkletNode(ctx, "tracker-salida", { numberOfInputs: 0, outputChannelCount: [2] });
    nodo.connect(ctx.destination);
    worker = new Worker("worker-tracker.js", { type: "module" });
    worker.onmessage = (e) => { if (e.data.t === "error") aviso("Fallo del sonido: " + e.data.msg); };
    const canal = new MessageChannel();
    worker.postMessage({ t: "inicio", rate: ctx.sampleRate, puerto: canal.port1 }, [canal.port1]);
    worker.postMessage({ t: "cancion", c: C });
    if ($("#osc").checked) worker.postMessage({ t: "osciloscopio", on: true });
    worker.postMessage({ t: "silenciar", m: mascara() });
    nodo.port.onmessage = (e) => alSonar(e.data);
    nodo.port.postMessage({ t: "puerto", puerto: canal.port2 }, [canal.port2]);
  })();
  await listoAudio;
  if (ctx.state !== "running") await ctx.resume();
}
function mandar(m) { if (worker) worker.postMessage(m); }
function enviarCancion() { mandar({ t: "cancion", c: C }); }
// Sin sonar ni tocar nada durante un rato, el audio se duerme para no gastar batería.
setInterval(() => { if (ctx && ctx.state === "running" && !pos.tocando && !teclasPulsadas.size && Date.now() - ultimaActividad > 10000) ctx.suspend(); }, 2000);

function alSonar(d) {
  if (prueba) { ultimaActividad = Date.now(); if (d.info) prueba.avance(d.info); return; }   // suena una melodía del generador, no la canción abierta
  if (d.info) {
    const antes = pos;
    pos = d.info;
    if (pos.tocando) ultimaActividad = Date.now();
    if (pos.tocando && $("#seguir").checked && pos.o !== ordenSel && pos.o < C.orden.length) { ordenSel = pos.o; sel = null; pintarTodo(); }
    else if (antes.o !== pos.o || antes.tocando !== pos.tocando) pintarSecciones();
    if (antes.tocando !== pos.tocando) pintarTransporte();
  }
  if (d.voces) ultimasVoces = d.voces;
  pedirDibujo();
}
let dibujoPedido = false;
function pedirDibujo() {
  if (dibujoPedido) return; dibujoPedido = true;
  requestAnimationFrame(() => { dibujoPedido = false; if (modoTracker()) { trk.pintarCabezal(); return; } pintarRegla(); pintarMapa(); pintarRejillaCabezal(); pintarOsc(); });
}
const modoTracker = () => document.body.classList.contains("tracker");

async function tocar(modo, desde) {
  await audio();
  if (pos.tocando && !desde && modoSonando === modo) return parar();
  modoSonando = modo;
  mandar({ t: "tocar", modo, desde: desde || (modo === "bloque" ? { o: ordenSel, f: 0 } : { o: 0, f: 0 }) });
  pos = { ...pos, tocando: true }; pintarTransporte();
}
let modoSonando = null;
function parar() { mandar({ t: "parar" }); pos = { ...pos, tocando: false }; modoSonando = null; pintarTransporte(); pedirDibujo(); }

const teclasPulsadas = new Map();
async function oir(voz, n, i, v) { await audio(); mandar({ t: "previa", voz, n, i, v: v ?? 15 }); }
function soltar(voz) { mandar({ t: "soltar", voz }); }
async function oirUn(voz, n, i, v, ms = 350) {
  await oir(voz, n, i, v);
  clearTimeout(oirUn.t[voz]); oirUn.t[voz] = setTimeout(() => soltar(voz), ms);
}
oirUn.t = {};

// ---------- Ayudas de la canción ----------
const M = () => MAQUINAS[C.maquina];
const filaOrden = () => C.orden[ordenSel] || C.orden[0];
const pistaDe = (v) => C.patrones[v][filaOrden()[v]];
const vocesDe = () => filaOrden().map((p, v) => C.patrones[v][p]);
// Cada combinación distinta de patrones del orden recibe una letra: A, B, C…
function letras() {
  const vistas = new Map();
  return C.orden.map((t) => { const k = t.join(","); if (!vistas.has(k)) vistas.set(k, letraN(vistas.size)); return vistas.get(k); });
}
const letraN = (k) => String.fromCharCode(65 + (k % 26)) + (k >= 26 ? Math.floor(k / 26) + 1 : "");
const vacia = () => Array(C.filas).fill(null);
// Efectos con nombre del modo guiado, guardados como comandos de tracker.
function ponerFx(c, cmd, valor) {
  let fx = (c.fx || []).filter((f) => f && f[0] !== cmd);
  if (valor != null) { if (fx.length >= 2) fx = fx.slice(0, 1); fx.push([cmd, valor]); }
  if (fx.length) c.fx = fx; else delete c.fx;
}
const instDe = (i) => C.instrumentos[i];
const color = (i) => COLORES[i % COLORES.length];
function instVoz(v = vozSel) {
  const i = C.porVoz?.[v];
  if (i != null && C.instrumentos[i] && sirveParaVoz(C.maquina, C.instrumentos[i], v)) return i;
  const j = C.instrumentos.findIndex((x) => sirveParaVoz(C.maquina, x, v) && x.tipo !== "bateria");
  return j >= 0 ? j : C.instrumentos.findIndex((x) => sirveParaVoz(C.maquina, x, v));
}
function kit(v = vozSel) {
  return C.instrumentos.map((x, i) => ({ x, i })).filter(({ x }) => x.tipo === "bateria" && sirveParaVoz(C.maquina, x, v));
}
const modoVoz = (v = vozSel) => (C.modos && C.modos[v]) || "notas";
function notasDe(pista) {
  const out = [], F = C.filas;
  for (let f = 0; f < F; f++) {
    const c = pista[f];
    if (!tieneNota(c)) continue;
    let g = f + 1; while (g < F && !esEvento(pista[g])) g++;
    out.push({ f, n: c.n, len: g - f, c });
  }
  return out;
}
function enEscala(n) {
  const e = C.escala || { tonica: 0, tipo: "cromática" };
  const esc = ESCALAS[e.tipo] || ESCALAS["cromática"];
  return esc.includes(((n - e.tonica) % 12 + 12) % 12);
}
// Quita los cortes que no cortan nada (los que quedan sueltos al borrar o mover notas).
function normalizar(p) {
  let sonando = false;
  for (let f = 0; f < p.length; f++) {
    const c = p[f];
    if (!esEvento(c)) continue;
    if (c.n >= 0) sonando = true;
    else if (!sonando) { const { n, ...resto } = c; p[f] = Object.keys(resto).length ? resto : null; }
    else sonando = false;
  }
}

// ---------- Historia (deshacer) ----------
function apuntar() { historia.push(JSON.stringify(C)); if (historia.length > 200) historia.shift(); futuro = []; pintarHistoria(); }
function cambio(sinDibujar) { enviarCancion(); guardar(); if (!sinDibujar) pintarTodo(); }
function deshacer() { if (!historia.length) return; futuro.push(JSON.stringify(C)); C = JSON.parse(historia.pop()); sel = null; arreglarSeleccion(); enviarCancion(); guardar(); pintarTodo(); }
function rehacer() { if (!futuro.length) return; historia.push(JSON.stringify(C)); C = JSON.parse(futuro.pop()); sel = null; arreglarSeleccion(); enviarCancion(); guardar(); pintarTodo(); }
function pintarHistoria() { $("#deshacer").disabled = !historia.length; $("#rehacer").disabled = !futuro.length; }
function arreglarSeleccion() {
  if (ordenSel >= C.orden.length) ordenSel = C.orden.length - 1;
  if (vozSel >= M().voces) vozSel = 0;
  if (cursor >= C.filas) cursor = 0;
}

// ---------- Edición de notas ----------
function maxLargo(p, f) { let g = f + 1; while (g < C.filas && !tieneNota(p[g])) g++; return g - f; }
const soloFx = (c) => (c && c.fx ? { fx: c.fx } : null);
function ponerNota(f, n, len, base) {
  const p = pistaDe(vozSel), F = C.filas;
  len = Math.max(1, Math.min(len, F - f));
  const celda = { n, i: base?.i ?? instVoz() };
  if (base?.v != null && base.v !== 15) celda.v = base.v;
  const fx = base ? base.fx : p[f]?.fx;
  if (fx && fx.length) celda.fx = fx.map((x) => [...x]);
  p[f] = celda;
  // Dentro de la nota no puede empezar otra; los efectos sueltos se conservan.
  for (let k = f + 1; k < f + len; k++) p[k] = soloFx(p[k]);
  if (f + len < F && !esEvento(p[f + len])) p[f + len] = { ...(p[f + len] || {}), n: -1 };
  normalizar(p);
}
function quitarNota(f) {
  const p = pistaDe(vozSel);
  let antes = f - 1; while (antes >= 0 && !esEvento(p[antes])) antes--;
  const sonabaAntes = antes >= 0 && p[antes].n >= 0;
  p[f] = sonabaAntes ? { n: -1 } : null;
  normalizar(p);
}
function notaEn(f) { return notasDe(pistaDe(vozSel)).find((x) => x.f === f) || null; }

// ---------- Dibujo ----------
const dpr = () => window.devicePixelRatio || 1;
const tactil = () => matchMedia("(pointer: coarse)").matches;
function lienzo(cv, w, h) {
  const r = dpr();
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); cv.style.width = w + "px"; cv.style.height = h + "px"; }
  const g = cv.getContext("2d"); g.setTransform(r, 0, 0, r, 0, 0); return g;
}
function filasVisibles() {
  if (modoVoz() === "bateria") return kit().map((k) => ({ tipo: "kit", ...k }));
  const out = []; for (let n = NMAX; n >= NMIN; n--) out.push({ tipo: "nota", n }); return out;
}
const altoFila = () => (modoVoz() === "bateria" ? RHB : RH);

function pintarTeclas() {
  const filas = filasVisibles(), h = altoFila(), cv = $("#teclas"), KW = anchoTeclas();
  const g = lienzo(cv, KW, filas.length * h);
  g.font = "11px system-ui"; g.textBaseline = "middle";
  filas.forEach((r, k) => {
    const y = k * h;
    if (r.tipo === "kit") {
      g.fillStyle = k % 2 ? "#221f52" : "#2b2766"; g.fillRect(0, y, KW, h);
      g.fillStyle = color(r.i); g.fillRect(0, y, 4, h);
      g.fillStyle = "#ecebff"; g.font = "12px system-ui";
      const t = r.x.nombre; g.fillText(t.length > 15 ? t.slice(0, 14) + "…" : t, 8, y + h / 2);
      return;
    }
    const negra = [1, 3, 6, 8, 10].includes(r.n % 12);
    g.fillStyle = negra ? "#14122e" : enEscala(r.n) ? "#ecebff" : "#a9a6c8"; g.fillRect(0, y, KW, h - 1);
    if (teclaIluminada === r.n) { g.fillStyle = "#8f86ff"; g.fillRect(0, y, KW, h - 1); }
    if (r.n % 12 === 0 || h > 13) {
      g.fillStyle = negra ? "#a9a6dc" : "#14122e";
      g.fillText(nombreNota(r.n), 4, y + h / 2);
    }
  });
  g.fillStyle = "#3a3678"; g.fillRect(KW - 1, 0, 1, filas.length * h);
}
let teclaIluminada = null;

function pintarRegla() {
  const cv = $("#regla"), w = C.filas * CW, h = 22;
  const g = lienzo(cv, w, h);
  g.fillStyle = "#221f52"; g.fillRect(0, 0, w, h);
  g.font = "11px ui-monospace, monospace"; g.textBaseline = "middle";
  for (let f = 0; f < C.filas; f++) {
    const x = f * CW;
    if (f === cursor) { g.fillStyle = "rgba(182,242,255,.25)"; g.fillRect(x, 0, CW, h); }
    if (pos.tocando && pos.o === ordenSel && pos.f === f) { g.fillStyle = "#b6f2ff"; g.fillRect(x, h - 4, CW, 4); }
    g.fillStyle = f % 16 === 0 ? "#ecebff" : f % 4 === 0 ? "#a9a6dc" : "#5e5a9e";
    if (f % 4 === 0 || CW > 24) g.fillText(String(f + 1), x + 3, h / 2);
    g.fillStyle = "#3a3678"; g.fillRect(x, f % 4 === 0 ? 0 : h - 6, 1, f % 4 === 0 ? h : 6);
  }
  g.fillStyle = "#3a3678"; g.fillRect(0, h - 1, w, 1);
  $("#esquina").style.width = anchoTeclas() + "px"; $("#esquina").style.height = h + "px";
}

function pintarRejilla() {
  const filas = filasVisibles(), h = altoFila(), w = C.filas * CW, H = filas.length * h;
  const g = lienzo($("#rejilla"), w, H);
  const drum = modoVoz() === "bateria";
  // Fondo por filas
  filas.forEach((r, k) => {
    const y = k * h;
    if (drum) g.fillStyle = k % 2 ? "#14112f" : "#191640";
    else { const negra = [1, 3, 6, 8, 10].includes(r.n % 12); g.fillStyle = !enEscala(r.n) ? "#0d0b24" : negra ? "#16133a" : "#1c1947"; }
    g.fillRect(0, y, w, h);
    if (!drum && r.n % 12 === 0) { g.fillStyle = "#3a3678"; g.fillRect(0, y + h - 1, w, 1); }
  });
  // Columnas
  for (let f = 0; f <= C.filas; f++) {
    g.fillStyle = f % 16 === 0 ? "#5e5a9e" : f % 4 === 0 ? "#3a3678" : "#221f4f";
    g.fillRect(f * CW, 0, 1, H);
  }
  // Cursor
  g.fillStyle = "rgba(182,242,255,.07)"; g.fillRect(cursor * CW, 0, CW, H);
  const yDe = (n) => (NMAX - n) * RH;
  // Notas de las otras voces, como sombra
  if (!drum) vocesDe().forEach((p, v) => {
    if (v === vozSel) return;
    for (const x of notasDe(p)) {
      const ins = instDe(x.c.i); if (ins && ins.tipo === "bateria") continue;
      if (x.n < NMIN || x.n > NMAX) continue;
      g.strokeStyle = "rgba(169,166,220,.35)"; g.lineWidth = 1;
      g.strokeRect(x.f * CW + 1.5, yDe(x.n) + 1.5, x.len * CW - 3, RH - 3);
    }
  });
  // Notas de la voz elegida
  const p = pistaDe(vozSel);
  if (drum) {
    const filasKit = filas.map((r) => r.i);
    p.forEach((c, f) => {
      if (!tieneNota(c)) return;
      let k = filasKit.indexOf(c.i);
      const y = k >= 0 ? k * h : -1;
      if (y < 0) return;
      g.fillStyle = color(c.i); g.globalAlpha = c.v != null ? 0.45 + 0.55 * c.v / 15 : 1;
      g.beginPath(); g.roundRect(f * CW + 3, y + 4, CW - 6, h - 8, 4); g.fill(); g.globalAlpha = 1;
      if (sel === f) { g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke(); }
    });
  } else {
    g.font = "11px system-ui"; g.textBaseline = "middle";
    for (const x of notasDe(p)) {
      if (x.n < NMIN || x.n > NMAX) continue;
      const y = yDe(x.n), X = x.f * CW, W = x.len * CW;
      g.fillStyle = color(x.c.i); g.globalAlpha = x.c.v != null ? 0.45 + 0.55 * x.c.v / 15 : 1;
      g.beginPath(); g.roundRect(X + 1, y + 1, W - 2, RH - 2, 3); g.fill(); g.globalAlpha = 1;
      if (sel === x.f) { g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke(); }
      g.fillStyle = "rgba(255,255,255,.55)"; g.fillRect(X + W - 5, y + 3, 2, RH - 6);
      let marca = "";
      if (fxDe(x.c, "3")) marca += "↗"; if (fxDe(x.c, "4")) marca += "∿"; if (fxDe(x.c, "0")) marca += "♯";
      const ins = instDe(x.c.i);
      const txt = (marca ? marca + " " : "") + (W > 70 && ins ? ins.nombre : W > 34 ? nombreNota(x.n) : "");
      if (txt) { g.fillStyle = "#14122e"; g.fillText(txt, X + 4, y + RH / 2 + 0.5, W - 10); }
    }
  }
  pintarRejillaCabezal(g);
}
let cabezalAnterior = -1;
function pintarRejillaCabezal() {
  // El cabezal se dibuja como una capa aparte (una línea) para no repintar toda la rejilla.
  let linea = $("#cabezal");
  if (!linea) {
    linea = el("div", { id: "cabezal" });
    Object.assign(linea.style, { position: "absolute", top: "0", width: CW + "px", background: "rgba(182,242,255,.12)", borderLeft: "2px solid #b6f2ff", pointerEvents: "none", zIndex: 1, gridColumn: "2", gridRow: "2" });
    $("#rollo-in").append(linea);
  }
  const visible = pos.tocando && pos.o === ordenSel;
  linea.style.display = visible ? "block" : "none";
  if (!visible) return;
  // La capa vive en la celda de la rejilla: se mide desde su esquina.
  const KW = anchoTeclas();
  linea.style.left = (pos.f * CW) + "px";
  linea.style.top = "0";
  linea.style.height = $("#rejilla").style.height;
  if (pos.f !== cabezalAnterior) {
    cabezalAnterior = pos.f;
    const r = $("#rollo"), x = KW + pos.f * CW;
    if (x < r.scrollLeft + KW || x > r.scrollLeft + r.clientWidth - CW * 2) r.scrollLeft = Math.max(0, x - KW - CW * 2);
  }
}

function pintarMapa() {
  const cv = $("#mapa-c"), w = cv.parentElement.clientWidth || 600, h = 54;
  const g = lienzo(cv, w, h), nv = M().voces, lh = h / nv, cw = w / C.filas;
  g.fillStyle = "#221f52"; g.fillRect(0, 0, w, h);
  vocesDe().forEach((p, v) => {
    const y0 = v * lh;
    if (v === vozSel) { g.fillStyle = "rgba(143,134,255,.18)"; g.fillRect(0, y0, w, lh); }
    const ns = notasDe(p);
    const ps = ns.map((x) => x.n); const lo = Math.min(...ps, 200), hi = Math.max(...ps, 0);
    for (const x of ns) {
      const t = hi > lo ? (x.n - lo) / (hi - lo) : 0.5;
      const y = y0 + 2 + (1 - t) * (lh - 6);
      g.fillStyle = color(x.c.i); g.globalAlpha = (mascara() >> v) & 1 ? 0.3 : 1;
      g.fillRect(x.f * cw, y, Math.max(2, x.len * cw - 1), 3);
    }
    g.globalAlpha = 1;
    g.fillStyle = "#3a3678"; g.fillRect(0, y0 + lh - 1, w, 1);
  });
  g.fillStyle = "rgba(182,242,255,.5)"; g.fillRect(cursor * cw, 0, 1, h);
  if (pos.tocando && pos.o === ordenSel) { g.fillStyle = "#b6f2ff"; g.fillRect(pos.f * cw, 0, 2, h); }
}

function pintarOsc() {
  if (!$("#osc").checked || !ultimasVoces) return;
  document.querySelectorAll(".voz canvas").forEach((cv, v) => {
    const d = ultimasVoces[v]; if (!d) return;
    const w = cv.clientWidth || 140, h = 26, g = lienzo(cv, w, h);
    g.clearRect(0, 0, w, h);
    let m = 0; for (let i = 0; i < d.length; i++) m += d[i]; m /= d.length;
    // Se busca un cruce por cero para que la onda se quede quieta.
    let ini = 0; for (let i = 1; i < d.length / 2; i++) if (d[i - 1] - m < 0 && d[i] - m >= 0) { ini = i; break; }
    const n = Math.min(d.length - ini, 256);
    g.strokeStyle = color(instVoz(v)); g.lineWidth = 1.5; g.beginPath();
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * w, y = h / 2 - (d[ini + i] - m) / 12000 * h; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  });
}

// ---------- Paneles ----------
function pintarCabecera() {
  document.body.classList.toggle("ay", C.maquina === "ay");
  document.body.classList.toggle("gb", C.maquina === "gb");
  $("#titulo").value = C.titulo;
  const varNom = (VARIANTES[C.maquina].find((v) => v[1] === (C.variante || 0)) || VARIANTES[C.maquina][0])[0];
  $("#maquina").textContent = C.maquina === "sid" ? "Commodore 64 · " + varNom.split(" ")[0] : varNom;
  $("#explica").innerHTML = `<b>${esc(C.maquina === "ay" ? varNom : NOMBRE_MAQ[C.maquina])}:</b> ${esc(EXPLICA[C.maquina])}`;
  const vel = $("#velocidad"); vel.innerHTML = "";
  for (let s = 1; s <= 31; s++) vel.append(el("option", { value: s }, `${s} · ${Math.round(hzDe(C) * 60 / (s * 4))} BPM`));
  vel.value = C.velocidad;
  $("#swing").checked = !!C.swing;
  // Con un groove (modo tracker), la velocidad y el swing no cuentan.
  const groove = C.groove && C.groove.length;
  vel.disabled = $("#swing").disabled = !!groove;
  vel.title = groove ? `Manda el groove (${C.groove.join(" ")}): se cambia en el modo tracker` : "Fotogramas por fila: cuantos menos, más rápido";
  $("#filas").value = C.filas;
  document.title = (C.titulo || "Sin título") + " · Componer";
}
function pintarTransporte() {
  const sonando = pos.tocando;
  $("#tocar").textContent = sonando && modoSonando === "cancion" ? "■ Parar" : "▶ Canción";
  $("#tocar-bloque").textContent = sonando && modoSonando === "bloque" ? "■ Parar" : "▶ Sección";
  $("#tocar-bloque").classList.toggle("on", sonando && modoSonando === "bloque");
  const d = duracion(C);
  $("#estado").textContent = `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, "0")} de canción`;
}
function pintarSecciones() {
  const cont = $("#secciones"); cont.innerHTML = "";
  cont.append(el("span", { class: "tit" }, "Secciones"));
  const nombres = letras();
  C.orden.forEach((b, k) => {
    const cls = ["sec"]; if (k === ordenSel) cls.push("on"); if (pos.tocando && pos.o === k) cls.push("sonando"); if ((C.bucle || 0) === k && C.orden.length > 1) cls.push("bucle");
    cont.append(el("button", { class: cls.join(" "), title: `Sección ${nombres[k]} (${k + 1}.ª en la canción)` + ((C.bucle || 0) === k ? ". Al acabar la canción vuelve aquí" : ""), onclick: () => { ordenSel = k; sel = null; pintarTodo(); } }, nombres[k]));
  });
  cont.append(el("button", { class: "sec", title: "Añadir una sección vacía", onclick: () => seccion("nueva") }, "+"));
}
function mascara() { return C.silencios || 0; }
function pintarVoces() {
  const cont = $("#voces"); cont.innerHTML = "";
  VOCES[C.maquina].forEach((nombre, v) => {
    const i = instVoz(v), ins = instDe(i);
    const muda = (mascara() >> v) & 1;
    const b = el("div", { class: "voz" + (v === vozSel ? " on" : ""), role: "button", tabindex: 0, onclick: (e) => { if (e.target.closest("button")) return; vozSel = v; sel = null; pintarTodo(); centrar(); } },
      el("b", {}, nombre),
      el("button", { class: "modo", title: "Ver como notas o como batería", onclick: () => { apuntar(); C.modos = C.modos || []; C.modos[v] = modoVoz(v) === "bateria" ? "notas" : "bateria"; vozSel = v; sel = null; cambio(); centrar(); } }, modoVoz(v) === "bateria" ? "Batería" : "Notas"),
      el("button", { class: "muda" + (muda ? " on" : ""), title: muda ? "Volver a oír esta voz" : "Silenciar esta voz", onclick: () => { C.silencios = mascara() ^ (1 << v); mandar({ t: "silenciar", m: mascara() }); guardar(); pintarVoces(); pintarMapa(); } }, muda ? "Muda" : "🔈"),
      el("small", {}, ins ? "Instrumento: " + ins.nombre : ""),
      el("canvas", { height: 26 }));
    cont.append(b);
  });
}
function pintarInstrumentos() {
  const cont = $("#insts"); cont.innerHTML = "";
  const actual = instVoz();
  const lista = C.instrumentos.map((x, i) => ({ x, i })).filter(({ x }) => sirveParaVoz(C.maquina, x, vozSel));
  const grupo = (tit, xs) => {
    if (!xs.length) return;
    cont.append(el("div", { class: "suave", style: "font-size:12px;margin:8px 0 2px" }, tit));
    for (const { x, i } of xs) {
      const it = el("div", { class: "inst" + (i === actual ? " on" : ""), title: x.desc || "", onclick: (e) => { if (e.target.closest(".oir")) return; elegirInst(i); } },
        el("i", { style: `background:${color(i)}` }), el("span", {}, x.nombre),
        el("button", { class: "oir", title: "Escuchar", onclick: () => oirUn(vozSel, x.tipo === "bateria" ? x.nota : 48 + (vozSel === 0 ? 12 : 0), i, 15, 450) }, "▶"),
        el("small", {}, x.desc || ""));
      cont.append(it);
    }
  };
  grupo("Melodía", lista.filter(({ x }) => x.tipo !== "bateria"));
  grupo("Batería", lista.filter(({ x }) => x.tipo === "bateria"));
}
function elegirInst(i) {
  apuntar();
  C.porVoz = C.porVoz || []; C.porVoz[vozSel] = i;
  if (sel != null) { const c = pistaDe(vozSel)[sel]; if (tieneNota(c)) { c.i = i; const ins = instDe(i); if (ins.tipo === "bateria" && modoVoz() === "bateria") c.n = ins.nota; } }
  const x = instDe(i);
  oirUn(vozSel, x.tipo === "bateria" ? x.nota : (sel != null ? pistaDe(vozSel)[sel]?.n : null) ?? 48, i, 15, 400);
  cambio();
}
function pintarNotaPanel() {
  const cont = $("#nota-panel"); cont.innerHTML = "";
  const x = sel != null ? notaEn(sel) : null;
  if (!x) {
    cont.append(el("span", { class: "suave" }, modoVoz() === "bateria"
      ? "Pulsa en una casilla para poner un golpe y otra vez para quitarlo. Arrastra para poner varios seguidos."
      : tactil() ? "Toca la rejilla para poner una nota y arrastra para alargarla. Toca una nota para elegirla y arrástrala para moverla; «Borrar» la quita. Con dos dedos mueves la vista."
      : "Pulsa en la rejilla para poner una nota y arrastra para alargarla. Arrastra una nota para moverla; doble clic o clic derecho la borra."));
    return;
  }
  const ins = instDe(x.c.i);
  const cambiar = (fn) => { apuntar(); const c = pistaDe(vozSel)[x.f]; fn(c); cambio(); };
  const selInst = el("select", { onchange: (e) => cambiar((c) => { c.i = +e.target.value; }) },
    C.instrumentos.map((y, i) => sirveParaVoz(C.maquina, y, vozSel) ? el("option", { value: i, selected: i === x.c.i }, y.nombre) : null));
  // Cada efecto con nombre es un comando de tracker con un valor; otro valor se ve como «A medida».
  const efecto = (nombre, cmd, opciones) => {
    const f = fxDe(x.c, cmd), actual = f ? f[1] : null;
    const conocida = opciones.some(([, v]) => v === actual);
    return el("label", { class: "grupo" }, nombre,
      el("select", { onchange: (e) => cambiar((c) => { const v = e.target.value; if (v === "a") return; ponerFx(c, cmd, v === "" ? null : +v); }) },
        opciones.map(([t, v]) => el("option", { value: v ?? "", selected: v === actual }, t)),
        !conocida ? el("option", { value: "a", selected: true }, `A medida (${cmd}${actual.toString(16).toUpperCase().padStart(2, "0")})`) : null));
  };
  cont.append(
    el("span", { class: "grupo" }, el("b", {}, ins?.tipo === "bateria" && ins.tono?.abs ? ins.nombre : nombreNota(x.n)), el("span", { class: "suave" }, ` fila ${x.f + 1} · ${x.len} ${x.len === 1 ? "fila" : "filas"}`)),
    el("label", { class: "grupo" }, "Instrumento", selInst));
  if (C.maquina !== "sid") cont.append(el("label", { class: "grupo", title: "Fuerza de la nota" }, "Volumen",
    el("input", { type: "range", min: 1, max: 15, value: x.c.v ?? 15, style: "width:90px", onchange: (e) => cambiar((c) => { const v = +e.target.value; if (v === 15) delete c.v; else c.v = v; }) })));
  if (!(ins?.tono?.abs)) cont.append(
    efecto("Vibrato", "4", [["No", null], ["Suave", VIB_NIVEL[1]], ["Medio", VIB_NIVEL[2]], ["Fuerte", VIB_NIVEL[3]]]),
    efecto("Deslizar", "3", [["No", null], ["Lento", DES_NIVEL[1]], ["Medio", DES_NIVEL[2]], ["Rápido", DES_NIVEL[3]]]),
    efecto("Arpegio", "0", [["Ninguno", null], ["Mayor", ACORDES.mayor], ["Menor", ACORDES.menor], ["Quinta", ACORDES.quinta], ["Octava", ACORDES.octava], ["Sus4", ACORDES.sus4], ["Disminuido", ACORDES.disminuido], ["Séptima", ACORDES.septima]]));
  cont.append(
    el("button", { class: "btn peq", onclick: () => oirUn(vozSel, x.n, x.c.i, x.c.v, 500) }, "🔊 Oír"),
    el("button", { class: "btn peq", onclick: borrarSel }, "Borrar"));
}
function pintarEscala() {
  const t = $("#tonica"), tp = $("#tipo-escala");
  if (!t.options.length) { NOMBRES.forEach((n, k) => t.append(el("option", { value: k }, n))); Object.keys(ESCALAS).forEach((n) => tp.append(el("option", { value: n }, n))); }
  t.value = C.escala?.tonica ?? 0; tp.value = C.escala?.tipo ?? "cromática";
}
function pintarOctava() { $("#oct-txt").textContent = "Octava " + octava; pintarPiano(); }
function pintarPiano() {
  const cont = $("#piano"); cont.innerHTML = "";
  if (modoVoz() === "bateria") {
    kit().forEach(({ x, i }, k) => {
      const b = el("div", { class: "bl", style: `border-top:4px solid ${color(i)}`, "data-kit": i }, x.nombre + (k < 7 ? ` (${"ZXCVBNM"[k]})` : ""));
      cont.append(b);
    });
    return;
  }
  const blancas = [0, 2, 4, 5, 7, 9, 11], total = 15;
  for (let k = 0; k < total; k++) {
    const n = (octava + Math.floor(k / 7)) * 12 + blancas[k % 7];
    cont.append(el("div", { class: "bl" + (enEscala(n) ? "" : " fuera"), "data-n": n }, k % 7 === 0 ? nombreNota(n) : ""));
  }
  for (let k = 0; k < total - 1; k++) {
    const b = blancas[k % 7]; if (b === 4 || b === 11) continue;
    const n = (octava + Math.floor(k / 7)) * 12 + b + 1;
    const ne = el("div", { class: "ne", "data-n": n });
    ne.style.left = `calc(${(k + 1) / total * 100}% - ${100 / total * 0.3}%)`; ne.style.width = `${100 / total * 0.6}%`;
    cont.append(ne);
  }
}
function pintarGuardado() {
  const s = sync.estado();
  const hace = ultimoGuardado ? "Guardada en este navegador" : "Aún sin cambios";
  $("#guardado").innerHTML = esc(hace) + ". " + (s.estado === "ok" ? `Sincronizada con tu cuenta (${esc(s.email)}).` : s.estado === "conectando" ? "Conectando con tu cuenta…" : s.estado === "fuera" ? "Para tenerla en todos tus dispositivos, entra en tu cuenta desde los ajustes del reproductor." : s.estado === "error" ? "No se ha podido sincronizar: " + esc(s.msg) : "");
}
function pintarTodo() {
  arreglarSeleccion();
  pintarCabecera(); pintarTransporte(); pintarHistoria(); pintarGuardado();
  if (modoTracker()) { trk.pintar(); return; }
  pintarSecciones(); pintarVoces(); pintarInstrumentos();
  pintarTeclas(); pintarRegla(); pintarRejilla(); pintarMapa(); pintarNotaPanel(); pintarEscala(); pintarPiano();
}
function centrar() {
  // Coloca la vista en las notas de la voz (o en el Do4 si está vacía).
  requestAnimationFrame(() => {
    const r = $("#rollo");
    if (modoVoz() === "bateria") { r.scrollTop = 0; return; }
    const ns = notasDe(pistaDe(vozSel)).map((x) => x.n).filter((n) => n >= NMIN && n <= NMAX);
    const medio = ns.length ? (Math.min(...ns) + Math.max(...ns)) / 2 : 48 + (vozSel === 0 ? 12 : 0);
    r.scrollTop = Math.max(0, (NMAX - medio) * RH - r.clientHeight / 2 + 22);
  });
}

// ---------- Ratón y dedos en la rejilla ----------
let arrastre = null;
function celdaDe(e) {
  const r = $("#rejilla").getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const f = Math.max(0, Math.min(C.filas - 1, Math.floor(x / CW)));
  if (modoVoz() === "bateria") { const k = Math.floor(y / RHB), filas = kit(); return { f, x, kit: filas[Math.max(0, Math.min(filas.length - 1, k))] }; }
  return { f, x, n: Math.max(NMIN, Math.min(NMAX, NMAX - Math.floor(y / RH))) };
}
function golpe(f, k, quitar) {
  const p = pistaDe(vozSel);
  if (quitar) { if (tieneNota(p[f]) && p[f].i === k.i) { p[f] = soloFx(p[f]); return true; } return false; }
  if (tieneNota(p[f]) && p[f].i === k.i) return false;
  p[f] = { ...(p[f] || {}), n: k.x.nota, i: k.i }; normalizar(p); return true;
}
// En pantallas táctiles, un dedo edita y dos dedos mueven la vista.
const dedos = new Map();
let pan = null;
const media = () => { const v = [...dedos.values()]; return { x: v.reduce((a, p) => a + p.x, 0) / v.length, y: v.reduce((a, p) => a + p.y, 0) / v.length }; };
function cancelarArrastre() {
  if (!arrastre) return;
  if (arrastre.cambio || arrastre.tipo === "golpes") { C = JSON.parse(historia.pop()); enviarCancion(); guardar(); }
  else historia.pop();
  soltar(vozSel); arrastre = null; sel = null; pintarTodo();
}
$("#rejilla").addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") {
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dedos.size >= 2) {
      cancelarArrastre();
      const r = $("#rollo"), m = media();
      pan = { x: m.x, y: m.y, sl: r.scrollLeft, st: r.scrollTop };
      $("#rejilla").setPointerCapture(e.pointerId);
      return;
    }
  }
  if (e.button === 2) return;
  e.preventDefault();
  const c = celdaDe(e);
  $("#rejilla").setPointerCapture(e.pointerId);
  cursor = c.f;
  if (modoVoz() === "bateria") {
    if (!c.kit) return;
    apuntar();
    const p = pistaDe(vozSel), habia = tieneNota(p[c.f]) && p[c.f].i === c.kit.i;
    golpe(c.f, c.kit, habia);
    if (!habia) { oirUn(vozSel, c.kit.x.nota, c.kit.i, 15, 250); sel = c.f; } else sel = null;
    arrastre = { tipo: "golpes", kit: c.kit, quitar: habia, ultima: c.f };
    cambio(); return;
  }
  const p = pistaDe(vozSel);
  const hit = notasDe(p).find((x) => c.f >= x.f && c.f < x.f + x.len && x.n === c.n);
  apuntar();
  if (hit) {
    sel = hit.f;
    const borde = c.x > (hit.f + hit.len) * CW - 8;
    arrastre = borde ? { tipo: "largo", nota: hit, cambio: false } : { tipo: "mover", nota: hit, f0: c.f, n0: c.n, cambio: false };
    if (!borde) oir(vozSel, hit.n, hit.c.i, hit.c.v);
    pintarTodo();
  } else {
    const len = Math.min(+$("#largo").value, maxLargo(p, c.f));
    ponerNota(c.f, c.n, len);
    sel = c.f;
    arrastre = { tipo: "largo", nota: notaEn(c.f), nueva: true, cambio: true };
    oir(vozSel, c.n, instVoz());
    cambio();
  }
});
$("#rejilla").addEventListener("pointermove", (e) => {
  if (dedos.has(e.pointerId)) dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pan) { const r = $("#rollo"), m = media(); r.scrollLeft = pan.sl - (m.x - pan.x); r.scrollTop = pan.st - (m.y - pan.y); return; }
  if (!arrastre) return;
  const c = celdaDe(e);
  if (arrastre.tipo === "golpes") {
    if (c.f === arrastre.ultima) return;
    arrastre.ultima = c.f;
    if (golpe(c.f, arrastre.kit, arrastre.quitar)) { if (!arrastre.quitar) oirUn(vozSel, arrastre.kit.x.nota, arrastre.kit.i, 15, 200); cambio(); }
    return;
  }
  const x = arrastre.nota;
  if (arrastre.tipo === "largo") {
    const p = pistaDe(vozSel);
    const len = Math.max(1, Math.min(c.f - x.f + 1, x.f + maxLargo(p, x.f) - x.f));
    if (len === notaEn(x.f)?.len) return;
    const cel = p[x.f]; quitarNota(x.f); ponerNota(x.f, x.n, len, cel);
    arrastre.cambio = true; cambio();
  } else {
    const df = c.f - arrastre.f0, dn = c.n - arrastre.n0;
    if (!df && !dn) return;
    const nf = Math.max(0, Math.min(C.filas - 1, x.f + df)), nn = Math.max(NMIN, Math.min(NMAX, x.n + dn));
    if (nf === x.f && nn === x.n) return;
    const p = pistaDe(vozSel), cel = p[x.f];
    quitarNota(x.f);
    const len = Math.min(x.len, maxLargo(p, nf));
    ponerNota(nf, nn, len, cel);
    if (nn !== x.n) { soltar(vozSel); oir(vozSel, nn, cel.i, cel.v); }
    arrastre = { ...arrastre, nota: notaEn(nf), f0: c.f, n0: c.n, cambio: true };
    sel = nf; cambio();
  }
});
function finArrastre() {
  if (!arrastre) return;
  if (!arrastre.cambio && arrastre.tipo !== "golpes") historia.pop();
  if (arrastre.tipo === "mover") soltar(vozSel);
  if (arrastre.nueva) setTimeout(() => soltar(vozSel), 150);
  arrastre = null; pintarHistoria(); pintarNotaPanel();
}
const finDedo = (e) => { dedos.delete(e.pointerId); if (pan) { if (!dedos.size) pan = null; return; } finArrastre(); };
$("#rejilla").addEventListener("pointerup", finDedo);
$("#rejilla").addEventListener("pointercancel", finDedo);
$("#rejilla").addEventListener("dblclick", (e) => { const c = celdaDe(e); if (modoVoz() === "bateria") return; const x = notasDe(pistaDe(vozSel)).find((y) => c.f >= y.f && c.f < y.f + y.len && y.n === c.n); if (x) { sel = x.f; borrarSel(); } });
$("#rejilla").addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const c = celdaDe(e);
  if (modoVoz() === "bateria") { if (c.kit && golpe(c.f, c.kit, true)) { apuntar(); cambio(); } return; }
  const x = notasDe(pistaDe(vozSel)).find((y) => c.f >= y.f && c.f < y.f + y.len && y.n === c.n);
  if (x) { sel = x.f; borrarSel(); }
});
function borrarSel() {
  if (sel == null) return;
  const p = pistaDe(vozSel); if (!tieneNota(p[sel])) return;
  apuntar();
  if (modoVoz() === "bateria") p[sel] = soloFx(p[sel]); else quitarNota(sel);
  normalizar(p); sel = null; cambio();
}
$("#teclas").addEventListener("pointerdown", (e) => {
  const r = $("#teclas").getBoundingClientRect(), y = e.clientY - r.top;
  if (modoVoz() === "bateria") { const k = kit()[Math.floor(y / RHB)]; if (k) oirUn(vozSel, k.x.nota, k.i, 15, 300); return; }
  const n = NMAX - Math.floor(y / RH);
  teclaIluminada = n; pintarTeclas();
  oir(vozSel, n, instVoz());
  // Si el dedo arrastra, el navegador desplaza la vista y la nota se corta.
  const fin = () => { soltar(vozSel); teclaIluminada = null; pintarTeclas(); window.removeEventListener("pointerup", fin); window.removeEventListener("pointercancel", fin); };
  window.addEventListener("pointerup", fin); window.addEventListener("pointercancel", fin);
});
$("#regla").addEventListener("click", (e) => { const r = $("#regla").getBoundingClientRect(); cursor = Math.max(0, Math.min(C.filas - 1, Math.floor((e.clientX - r.left) / CW))); pintarRegla(); pintarRejilla(); pintarMapa(); });
$("#regla").addEventListener("dblclick", () => tocar("cancion", { o: ordenSel, f: cursor }));
$("#mapa-c").addEventListener("click", (e) => {
  const r = e.target.getBoundingClientRect();
  vozSel = Math.min(M().voces - 1, Math.floor((e.clientY - r.top) / (r.height / M().voces)));
  cursor = Math.max(0, Math.min(C.filas - 1, Math.floor((e.clientX - r.left) / (r.width / C.filas))));
  sel = null; pintarTodo(); centrar();
});

// ---------- Piano y teclado ----------
function escribirAlTocar(n, i) {
  if (!$("#grabar").checked) return;
  apuntar();
  const largo = +$("#largo").value;
  if (modoVoz() === "bateria") { const p = pistaDe(vozSel); p[cursor] = { n, i }; normalizar(p); }
  else ponerNota(cursor, n, Math.min(largo, C.filas - cursor));
  sel = cursor;
  cursor = Math.min(C.filas - 1, cursor + largo);
  cambio();
}
function pulsar(clave, n, i) {
  if (teclasPulsadas.has(clave)) return;
  teclasPulsadas.set(clave, true);
  oir(vozSel, n, i);
  document.querySelectorAll(`#piano [data-n="${n}"], #piano [data-kit="${i}"]`).forEach((d) => d.classList.add("on"));
  escribirAlTocar(n, i);
}
function levantar(clave) {
  if (!teclasPulsadas.has(clave)) return;
  teclasPulsadas.delete(clave);
  if (!teclasPulsadas.size) soltar(vozSel);
  document.querySelectorAll("#piano .on").forEach((d) => d.classList.remove("on"));
}
$("#piano").addEventListener("pointerdown", (e) => {
  const d = e.target.closest("[data-n],[data-kit]"); if (!d) return;
  e.preventDefault();
  if (d.dataset.kit != null) { const i = +d.dataset.kit; pulsar("p", instDe(i).nota, i); }
  else pulsar("p", +d.dataset.n, instVoz());
  const fin = () => { levantar("p"); window.removeEventListener("pointerup", fin); };
  window.addEventListener("pointerup", fin);
});
const TECLADO = { z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11, ",": 12, l: 13, ".": 14, "ñ": 15, "-": 16,
  q: 12, 2: 13, w: 14, 3: 15, e: 16, r: 17, 5: 18, t: 19, 6: 20, y: 21, 7: 22, u: 23, i: 24, 9: 25, o: 26, 0: 27, p: 28 };
document.addEventListener("keydown", (e) => {
  if (e.target.closest("input[type=text], input[type=number], select, textarea, dialog") || document.body.classList.contains("inicio")) return;
  if (modoTracker() && trk.teclaAbajo(e)) { e.preventDefault(); return; }
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? rehacer() : deshacer(); return; }
  if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); rehacer(); return; }
  if (modoTracker()) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === " ") { e.preventDefault(); tocar("cancion"); return; }
  if (k === "delete" || k === "backspace") { e.preventDefault(); borrarSel(); return; }
  if (k.startsWith("arrow")) {
    e.preventDefault();
    const x = sel != null ? notaEn(sel) : null;
    if (!x || modoVoz() === "bateria") {
      if (k === "arrowleft") cursor = Math.max(0, cursor - 1); else if (k === "arrowright") cursor = Math.min(C.filas - 1, cursor + 1);
      pintarRegla(); pintarRejilla(); pintarMapa(); return;
    }
    let nf = x.f, nn = x.n;
    if (k === "arrowup") nn += e.shiftKey ? 12 : 1; if (k === "arrowdown") nn -= e.shiftKey ? 12 : 1;
    if (k === "arrowleft") nf--; if (k === "arrowright") nf++;
    nf = Math.max(0, Math.min(C.filas - 1, nf)); nn = Math.max(NMIN, Math.min(NMAX, nn));
    apuntar(); const p = pistaDe(vozSel), cel = p[x.f]; quitarNota(x.f); ponerNota(nf, nn, Math.min(x.len, maxLargo(p, nf)), cel);
    sel = nf; oirUn(vozSel, nn, cel.i, cel.v, 250); cambio(); return;
  }
  if (e.repeat) return;
  if (modoVoz() === "bateria") {
    const idx = "zxcvbnm".indexOf(k), ks = kit();
    if (idx >= 0 && ks[idx]) { e.preventDefault(); pulsar(k, ks[idx].x.nota, ks[idx].i); }
    return;
  }
  if (k in TECLADO) { e.preventDefault(); pulsar(k, octava * 12 + TECLADO[k], instVoz()); }
});
document.addEventListener("keyup", (e) => { if (modoTracker()) trk.teclaArriba(e); else levantar(e.key.toLowerCase()); });
window.addEventListener("blur", () => { for (const k of [...teclasPulsadas.keys()]) levantar(k); });

// ---------- Controles ----------
$("#tocar").onclick = () => tocar("cancion");
$("#tocar-bloque").onclick = () => tocar("bloque");
$("#parar").onclick = parar;
$("#deshacer").onclick = deshacer;
$("#rehacer").onclick = rehacer;
$("#titulo").addEventListener("input", (e) => { C.titulo = e.target.value; document.title = (C.titulo || "Sin título") + " · Componer"; guardar(); });
$("#titulo").addEventListener("change", () => { apuntar(); historia.pop(); });
$("#velocidad").onchange = (e) => { apuntar(); C.velocidad = +e.target.value; cambio(); };
$("#swing").onchange = (e) => { apuntar(); C.swing = e.target.checked; cambio(); };
$("#filas").onchange = (e) => {
  const nf = +e.target.value;
  const pierde = nf < C.filas && C.patrones.some((pv) => pv.some((p) => p.slice(nf).some(esEvento)));
  if (pierde && !confirm(`Las notas a partir de la fila ${nf + 1} se borrarán. ¿Seguro?`)) { e.target.value = C.filas; return; }
  apuntar();
  C.patrones.forEach((pv) => pv.forEach((p) => { if (nf < p.length) p.length = nf; else while (p.length < nf) p.push(null); normalizar(p); }));
  C.filas = nf; cambio();
};
$("#osc").onchange = async (e) => { document.body.classList.toggle("osc", e.target.checked); localStorage.setItem("componer:osc", e.target.checked ? "1" : ""); if (worker) mandar({ t: "osciloscopio", on: e.target.checked }); };
$("#oct-menos").onclick = () => { octava = Math.max(1, octava - 1); pintarOctava(); };
$("#oct-mas").onclick = () => { octava = Math.min(6, octava + 1); pintarOctava(); };
$("#tonica").onchange = (e) => { C.escala = { ...(C.escala || {}), tonica: +e.target.value }; guardar(); pintarTodo(); };
$("#tipo-escala").onchange = (e) => { C.escala = { ...(C.escala || { tonica: 0 }), tipo: e.target.value }; guardar(); pintarTodo(); };
$("#inst-ajustar").onclick = () => editarInstrumento(instVoz());
$("#inst-copiar").onclick = () => {
  apuntar(); const i = instVoz(), x = copia(instDe(i));
  x.nombre = x.nombre + " (copia)"; C.instrumentos.push(x);
  C.porVoz[vozSel] = C.instrumentos.length - 1; cambio(); editarInstrumento(C.instrumentos.length - 1);
};
// Los patrones que ya no suenan en ningún sitio del orden se borran y los demás se renumeran.
function limpiarPatrones() {
  C.patrones = C.patrones.map((pv, v) => {
    const usados = [...new Set(C.orden.map((t) => t[v]))].sort((a, z) => a - z), mapa = {};
    const nuevos = usados.map((k, j) => { mapa[k] = j; return pv[k] || vacia(); });
    C.orden.forEach((t) => (t[v] = mapa[t[v]]));
    return nuevos;
  });
}
function seccion(accion) {
  apuntar();
  const t = filaOrden();
  if (accion === "repetir") { C.orden.push([...t]); ordenSel = C.orden.length - 1; }
  else if (accion === "copia") { const nt = t.map((p, v) => C.patrones[v].push(copia(C.patrones[v][p])) - 1); C.orden.splice(ordenSel + 1, 0, nt); ordenSel++; }
  else if (accion === "nueva") { C.orden.push(t.map((_, v) => C.patrones[v].push(vacia()) - 1)); ordenSel = C.orden.length - 1; }
  else if (accion === "izq" && ordenSel > 0) { [C.orden[ordenSel - 1], C.orden[ordenSel]] = [C.orden[ordenSel], C.orden[ordenSel - 1]]; ordenSel--; }
  else if (accion === "der" && ordenSel < C.orden.length - 1) { [C.orden[ordenSel + 1], C.orden[ordenSel]] = [C.orden[ordenSel], C.orden[ordenSel + 1]]; ordenSel++; }
  else if (accion === "bucle") C.bucle = ordenSel;
  else if (accion === "quitar") {
    if (C.orden.length < 2) { historia.pop(); return aviso("La canción necesita al menos una sección."); }
    C.orden.splice(ordenSel, 1);
    if ((C.bucle || 0) >= C.orden.length || (C.bucle || 0) > ordenSel) C.bucle = Math.max(0, (C.bucle || 0) - 1);
    limpiarPatrones();
    ordenSel = Math.min(ordenSel, C.orden.length - 1);
  } else if (accion === "limpiar") { C.patrones[vozSel][t[vozSel]] = vacia(); }
  else { historia.pop(); return; }
  sel = null; cambio();
}
$("#sec-repetir").onclick = () => seccion("repetir");
$("#sec-copia").onclick = () => seccion("copia");
$("#sec-nueva").onclick = () => seccion("nueva");
$("#sec-izq").onclick = () => seccion("izq");
$("#sec-der").onclick = () => seccion("der");
$("#sec-bucle").onclick = () => seccion("bucle");
$("#sec-quitar").onclick = () => seccion("quitar");
$("#sec-limpiar").onclick = () => seccion("limpiar");
window.addEventListener("resize", () => pintarMapa());

// ---------- Diálogos ----------
const dlg = $("#dlg");
function dialogo(...hijos) { const d = $("#dlg-in"); d.innerHTML = ""; d.append(...hijos); if (!dlg.open) dlg.showModal(); }
const cerrar = () => dlg.close();
const pie = (...b) => el("div", { class: "pie" }, ...b);
let tAviso = null;
function aviso(t, ms = 4000) { const a = $("#aviso"); a.textContent = t; a.hidden = false; clearTimeout(tAviso); tAviso = setTimeout(() => (a.hidden = true), ms); }

function abrir(c, msg) {
  if (prueba) cerrar();
  quitarInicio();
  if (pos.tocando) parar();
  C = migrar(c); historia = []; futuro = []; ordenSel = 0; vozSel = 0; sel = null; cursor = 0;
  if (!C.porVoz) C.porVoz = [];
  enviarCancion(); guardar(true); pintarTodo(); centrar();
  if (msg) aviso(msg);
}
function elegirMaquina(titulo, alElegir, actual) {
  const opciones = [];
  for (const m of ["sid", "ay", "gb"]) for (const [nom, v] of VARIANTES[m]) opciones.push({ m, v, nom: m === "sid" ? "Commodore 64 · SID " + nom : nom });
  dialogo(el("h3", {}, titulo),
    el("div", { class: "lista-d" }, opciones.map((o) => el("div", { class: "it" },
      el("b", {}, o.nom), el("small", {}, EXPLICA[o.m]),
      el("div", { class: "acc" }, el("button", { class: "btn" + (actual && actual.m === o.m && actual.v === o.v ? " on" : ""), onclick: () => { cerrar(); alElegir(o.m, o.v); } }, "Elegir"))))),
    pie(el("button", { class: "btn", onclick: cerrar }, "Cancelar")));
}
$("#b-nueva").onclick = () => elegirMaquina("Canción nueva: ¿para qué máquina?", (m, v) => abrir(nuevaCancion(m, v), "Canción nueva. Pulsa en la rejilla para poner la primera nota."));
$("#maquina").onclick = () => elegirMaquina("Cambiar de máquina", (m, v) => {
  if (m === C.maquina) { apuntar(); C.variante = v; cambio(); return; }
  if (!confirm(`Las notas se conservan, pero los instrumentos se cambian por los de ${NOMBRE_MAQ[m]}${M().voces > MAQUINAS[m].voces ? " y la cuarta voz se pierde" : ""}. ¿Seguro?`)) return;
  apuntar(); convertir(m, v); cambio(); centrar();
}, { m: C.maquina, v: C.variante || 0 });

// Pasa la canción a otra máquina: mismas notas, instrumentos equivalentes por nombre.
function convertir(m, v) {
  const viejos = C.instrumentos, nuevos = copia(FABRICA[m]), nv = MAQUINAS[m].voces;
  const esBateria = (pv) => { const ns = pv.flat().filter(tieneNota); return ns.length && ns.filter((c) => viejos[c.i]?.tipo === "bateria").length > ns.length / 2; };
  // A qué voz nueva va cada voz vieja (en la Game Boy, la batería va a la voz de ruido).
  const destino = [];
  if (m === "gb") { let libre = 0; C.patrones.forEach((pv, k) => { if (esBateria(pv) && !destino.includes(3)) destino[k] = 3; else { while (libre === 3 || destino.includes(libre)) libre++; destino[k] = libre < 3 ? libre : -1; libre++; } }); }
  else C.patrones.forEach((pv, k) => (destino[k] = k < nv ? k : -1));
  const buscar = (vieja, voz) => {
    const ok = nuevos.map((x, i) => ({ x, i })).filter(({ x }) => sirveParaVoz(m, x, voz));
    return (ok.find(({ x }) => x.nombre === vieja?.nombre) || ok.find(({ x }) => (x.tipo || "") === (vieja?.tipo || "")) || ok[0] || { i: 0 }).i;
  };
  const patrones = Array.from({ length: nv }, () => [vacia()]);
  const orden = C.orden.map(() => Array(nv).fill(0));
  C.patrones.forEach((pv, k) => {
    const d = destino[k]; if (d == null || d < 0 || d >= nv) return;
    patrones[d] = pv.map((p) => p.map((c) => {
      if (!c || c.i == null) return c;
      const j = buscar(viejos[c.i], d);
      return tieneNota(c) && nuevos[j].tipo === "bateria" ? { ...c, i: j, n: nuevos[j].nota } : { ...c, i: j };
    }));
    C.orden.forEach((t, r) => (orden[r][d] = t[k]));
  });
  const modos = Array(nv).fill("notas");
  (C.modos || []).forEach((x, k) => { const d = destino[k]; if (d >= 0 && d < nv) modos[d] = x; });
  if (m === "gb") modos[3] = "bateria";
  C.modos = modos;
  C.porVoz = Array.from({ length: nv }, (_, k) => buscar(viejos[(C.porVoz || [])[destino.indexOf(k)]], k));
  C.instrumentos = nuevos; C.patrones = patrones; C.orden = orden; C.maquina = m; C.variante = v; C.silencios = 0;
  vozSel = 0; sel = null;
}

$("#b-plantillas").onclick = () => dialogo(el("h3", {}, "Plantillas por estilo"),
  el("p", { class: "suave", style: "margin-top:0" }, "Canciones cortas para escuchar, abrir y cambiar a tu gusto. Se abren como una canción nueva: no tocan la que tienes."),
  el("div", { class: "lista-d" }, PLANTILLAS.map((p) => el("div", { class: "it" },
    el("b", {}, p.nombre), el("small", {}, NOMBRE_MAQ[p.maquina] + ". " + p.desc),
    el("div", { class: "acc" }, el("button", { class: "btn primario", onclick: () => { cerrar(); abrir(p.crear(), `«${p.nombre}» abierta. Pulsa «▶ Canción» para oírla.`); } }, "Abrir"))))),
  pie(el("button", { class: "btn", onclick: cerrar }, "Cerrar")));

function fecha(t) { const d = new Date(t); return d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }); }
function misCanciones() {
  const t = todas(), lista = Object.values(t).filter((c) => !c.borrada).sort((a, z) => (z.cambiada || 0) - (a.cambiada || 0));
  dialogo(el("h3", {}, "Mis canciones"),
    lista.length ? el("div", { class: "lista-d" }, lista.map((c) => {
      const d = duracion(c);
      return el("div", { class: "it" + (c.id === C.id ? " on" : "") },
        el("b", {}, (c.titulo || "Sin título") + (c.id === C.id ? " (abierta)" : "")),
        el("small", {}, `${NOMBRE_MAQ[c.maquina]} · ${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, "0")} · ${fecha(c.cambiada || c.creada)}`),
        el("div", { class: "acc" },
          el("button", { class: "btn peq primario", onclick: () => { cerrar(); abrir(c); } }, "Abrir"),
          el("button", { class: "btn peq", title: "Escucharla en el reproductor", onclick: () => { cerrar(); if (c.id !== C.id) abrir(c); escucharEnReproductor(c.id); } }, "En el reproductor"),
          el("button", { class: "btn peq", onclick: () => { const n = copia(c); n.id = nuevaCancion().id; n.titulo = (c.titulo || "Sin título") + " (copia)"; n.creada = Date.now(); cerrar(); abrir(n, "Copia creada."); } }, "Duplicar"),
          el("button", { class: "btn peq", onclick: () => {
            if (!confirm(`¿Borrar «${c.titulo || "Sin título"}»? No se puede deshacer.`)) return;
            const tt = todas(); delete tt[c.id]; guardarTodas(tt); sync.borrar(c.id);
            if (c.id === C.id) { const otra = Object.values(tt).filter((x) => x && !x.borrada).sort((a, z) => (z.cambiada || 0) - (a.cambiada || 0))[0]; if (otra) abrir(otra); else { cerrar(); return mostrarInicio(); } }
            misCanciones();
          } }, "Borrar")));
    })) : el("p", {}, "Todavía no hay canciones guardadas."),
    pie(el("button", { class: "btn", onclick: cerrar }, "Cerrar")));
}
$("#b-mis").onclick = misCanciones;

async function compartir() {
  const url = await enlaceCancion(C, location.origin + location.pathname.replace(/componer\.html$/, ""));
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: C.titulo, text: `«${C.titulo}», hecha con Componer`, url });
    else { await navigator.clipboard.writeText(url); aviso("Enlace copiado: quien lo abra tendrá la canción entera."); }
  } catch (e) { if (e.name !== "AbortError") prompt("Copia este enlace:", url); }
}
function descargar(nombre, datos, tipo) {
  const a = el("a", { href: URL.createObjectURL(new Blob([datos], { type: tipo })), download: nombre });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const nombreArchivo = (c = C) => (c.titulo || "cancion").replace(/[\\/:*?"<>|]+/g, "").trim() || "cancion";
// Audio de una canción entera, generado en un worker aparte.
const hacerWav = (c, alAvanzar) => new Promise((bien, mal) => {
  const w = new Worker("worker-tracker.js", { type: "module" });
  w.onmessage = (e) => {
    if (e.data.t === "progreso") alAvanzar(e.data.f);
    else if (e.data.t === "wav") { w.terminate(); bien(e.data.buf); }
    else if (e.data.t === "error") { w.terminate(); mal(new Error(e.data.msg)); }
  };
  w.onerror = () => { w.terminate(); mal(new Error("no ha arrancado el motor de sonido")); };
  w.postMessage({ t: "wav", c, rate: 44100, segundos: duracion(c) });
});
async function exportarWav() {
  const barra = el("progress", { id: "progreso", max: 1, value: 0 });
  dialogo(el("h3", {}, "Exportar a WAV"), el("p", {}, "Generando el audio de la canción entera, con el chip emulado…"), barra);
  try { const buf = await hacerWav(C, (f) => (barra.value = f)); descargar(nombreArchivo() + ".wav", buf, "audio/wav"); cerrar(); aviso("WAV descargado."); }
  catch (e) { cerrar(); aviso("No se ha podido exportar: " + e.message); }
}
// Escuchar en el reproductor: la canción suena allí, en «Mis listas → Mis canciones», con la cola,
// el panel de voces y todo lo demás.
function escucharEnReproductor(id = C.id) {
  guardar(true);
  if (dentro) parent.postMessage({ t: "escuchar", id }, location.origin);
  else location.href = "./#mia=" + encodeURIComponent(id);
}
$("#b-mas").onclick = () => dialogo(el("h3", {}, "Exportar, compartir y abrir"),
  el("div", { class: "lista-d" },
    el("div", { class: "it" }, el("b", {}, "Escuchar en el reproductor"), el("small", {}, "La canción suena en el reproductor, junto a tus otras canciones, y se puede añadir a listas y favoritos."), el("div", { class: "acc" }, el("button", { class: "btn primario", onclick: () => { cerrar(); escucharEnReproductor(); } }, "Escuchar"))),
    el("div", { class: "it" }, el("b", {}, "Compartir enlace"), el("small", {}, "La canción entera viaja dentro del enlace: quien lo abra puede oírla y cambiarla."), el("div", { class: "acc" }, el("button", { class: "btn primario", onclick: () => { cerrar(); compartir(); } }, "Compartir"))),
    el("div", { class: "it" }, el("b", {}, "Exportar a WAV"), el("small", {}, "Audio sin pérdida para escucharlo o publicarlo en cualquier sitio."), el("div", { class: "acc" }, el("button", { class: "btn", onclick: exportarWav }, "Exportar"))),
    el("div", { class: "it" }, el("b", {}, "Descargar la canción"), el("small", {}, "Un archivo .json con todo (notas e instrumentos) para guardarlo o abrirlo en otro dispositivo."), el("div", { class: "acc" }, el("button", { class: "btn", onclick: () => { descargar(nombreArchivo() + ".componer.json", JSON.stringify(C), "application/json"); cerrar(); } }, "Descargar"))),
    el("div", { class: "it" }, el("b", {}, "Abrir un archivo"), el("small", {}, "Una canción descargada antes desde Componer."), el("div", { class: "acc" }, el("label", { class: "btn" }, "Elegir…", el("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const c = desdeCompartido(await f.text()); cerrar(); abrir(c, `«${c.titulo}» abierta.`); } catch (er) { aviso("Ese archivo no es una canción de Componer."); }
    } }))))),
  pie(el("button", { class: "btn", onclick: cerrar }, "Cerrar")));

// ---------- Generar una melodía ----------
// Compone una canción al azar con unos parámetros (tracker/generador.js) y la toca sin abrirla: la
// canción que se estaba editando no se toca ni se guarda nada hasta pulsar «Abrir en Componer».
let prueba = null;                       // { avance } mientras el generador tiene el sonido
const CLAVE_GEN = "componer:generador";
const minSeg = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
function soltarPrueba() {
  if (!prueba) return;
  mandar({ t: "parar" }); enviarCancion(); mandar({ t: "silenciar", m: mascara() });
  // Los últimos avisos de la melodía aún están en camino: se descartan para que no muevan la canción abierta.
  const fin = prueba = { avance() {} }; setTimeout(() => { if (prueba === fin) prueba = null; }, 300);
}
function abrirGenerador() {
  if (pos.tocando) parar();
  const enInicio = document.body.classList.contains("inicio");
  const op = { estilo: "sorpresa", sonido: "sorpresa", segundos: 30, bateria: "auto", velocidad: 0, notas: 0, tonica: null, escala: null, maquina: "sid", variante: 0 };
  try { Object.assign(op, JSON.parse(localStorage.getItem(CLAVE_GEN) || "{}")); } catch (e) {}
  if (!enInicio) { op.maquina = C.maquina; op.variante = C.variante || 0; }
  const hechas = []; let k = -1, sonando = false;

  const fichas = (campo, opciones, conTexto) => {
    const que = conTexto ? el("p", { class: "que", "aria-live": "polite" }) : null;
    const caja = el("div", { class: "fichas" }, opciones.map(([v, nombre]) => v === null ? el("span", { class: "sub" }, nombre) : el("button", { type: "button", "data-v": String(v), onclick: () => { op[campo] = v; pinta(); } }, nombre)));
    const pinta = () => { for (const b of caja.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === String(op[campo]))); if (que) que.textContent = (opciones.find(([v]) => v === op[campo]) || [])[2] || ""; };
    pinta();
    return [caja, que];
  };
  const grupo = (titulo, ...x) => el("fieldset", {}, el("legend", {}, titulo), x);
  const lista = (titulo, valor, opciones, alCambiar) => el("label", {}, titulo, el("select", { onchange: (e) => alCambiar(e.target.value) }, opciones.map(([v, t]) => el("option", { value: v, selected: String(v) === String(valor) }, t))));
  const maquinas = ["sid", "ay", "gb"].flatMap((m) => VARIANTES[m].map(([nom, v]) => [m + ":" + v, m === "sid" ? "Commodore 64 · " + nom : nom]));
  const res = el("div", { "aria-live": "polite" });
  const lanzar = el("button", { type: "button", class: "btn primario lanzar", onclick: () => nueva() }, "🎲 Generar");

  async function tocarla() {
    const c = hechas[k].cancion; sonando = true; pintaRes();
    await audio();
    if (!dlg.open || !sonando) return;
    // Las canciones suenan en bucle; los jingles, una vez.
    let empezada = false;
    prueba = { avance: (i) => {
      const b = res.querySelector("progress.avance");
      if (i.tocando) { empezada = true; if (b) b.value = (i.o + i.f / c.filas) / c.orden.length; }
      else if (empezada && c.jingle && sonando) { empezada = false; sonando = false; pintaRes(); }
    } };
    mandar({ t: "cancion", c }); mandar({ t: "tocar", modo: c.jingle ? "una" : "cancion", desde: { o: 0, f: 0 } });
  }
  function callar() { sonando = false; mandar({ t: "parar" }); pintaRes(); }
  function nueva() {
    try { localStorage.setItem(CLAVE_GEN, JSON.stringify(op)); } catch (e) {}
    hechas.push(generar(op)); if (hechas.length > 30) hechas.shift(); k = hechas.length - 1;
    lanzar.textContent = "🎲 Generar otra";
    tocarla(); res.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  const ir = (d) => { k += d; tocarla(); };
  function pintaRes() {
    const g = hechas[k], c = g.cancion; res.className = "res"; res.innerHTML = "";
    const wav = el("button", { type: "button", class: "btn", onclick: async () => {
      wav.disabled = true;
      try { const buf = await hacerWav(c, (f) => (wav.textContent = `Preparando… ${Math.round(f * 100)} %`)); descargar(nombreArchivo(c) + ".wav", buf, "audio/wav"); }
      catch (e) { aviso("No se ha podido descargar: " + e.message); }
      wav.disabled = false; wav.textContent = "Descargar WAV";
    } }, "Descargar WAV");
    res.append(
      el("div", { class: "linea" },
        el("button", { type: "button", class: "btn primario", onclick: () => (sonando ? callar() : tocarla()) }, sonando ? "■ Parar" : "▶ Escuchar"),
        el("input", { type: "text", value: c.titulo, "aria-label": "Título de la melodía", spellcheck: false, maxlength: 80, oninput: (e) => (c.titulo = e.target.value) })),
      el("progress", { class: "avance", max: 1, value: 0, "aria-label": "Avance" }),
      el("div", { class: "linea" },
        el("small", {}, `${ESTILOS[g.estilo].nombre} · ${SONIDOS[g.sonido].nombre} · ${minSeg(duracion(c))} · ${g.tonalidad} · ${g.ppm} BPM`),
        hechas.length > 1 ? el("span", { class: "cuenta" }, el("button", { type: "button", class: "btn peq", disabled: k === 0, "aria-label": "La anterior", onclick: () => ir(-1) }, "‹"), `${k + 1} de ${hechas.length}`, el("button", { type: "button", class: "btn peq", disabled: k === hechas.length - 1, "aria-label": "La siguiente", onclick: () => ir(1) }, "›")) : null),
      el("div", { class: "linea" },
        el("button", { type: "button", class: "btn primario", onclick: () => { cerrar(); abrir(c, `«${c.titulo || "Sin título"}» abierta y guardada en tus canciones.`); } }, "Abrir en Componer"),
        wav,
        el("button", { type: "button", class: "btn", title: "Archivo .componer.json, que se puede volver a abrir en Componer", onclick: () => descargar(nombreArchivo(c) + ".componer.json", JSON.stringify(c), "application/json") }, "Descargar la canción")));
  }
  dlg.addEventListener("close", () => { sonando = false; soltarPrueba(); }, { once: true });
  const sorpresa = ["sorpresa", "Sorpréndeme", "Cada vez, uno distinto"], deLista = (o) => Object.entries(o).map(([id, x]) => [id, x.nombre, x.desc]);
  dialogo(el("div", { class: "gen" },
    el("h3", {}, "Generar una melodía"),
    grupo("Estilo", ...fichas("estilo", [sorpresa, ...deLista(ESTILOS)], true)),
    grupo("Tipo de sonido", ...fichas("sonido", [sorpresa, ...deLista(SONIDOS)], true)),
    grupo("Duración aproximada", ...fichas("segundos", [[null, "Jingle"], [3, "3 s"], [5, "5 s"], [10, "10 s"], [null, "Canción"], [15, "15 s"], [30, "30 s"], [60, "1 min"], [120, "2 min"], [180, "3 min"], [240, "4 min"], [300, "5 min"], [360, "6 min"], [420, "7 min"]])),
    el("details", {}, el("summary", {}, "Más ajustes"), el("div", { class: "mas" },
      lista("Máquina", op.maquina + ":" + op.variante, maquinas, (v) => { const [m, x] = v.split(":"); op.maquina = m; op.variante = +x; }),
      lista("Batería", op.bateria, [["auto", "La del estilo"], ["si", "Con batería"], ["no", "Sin batería"]], (v) => (op.bateria = v)),
      lista("Velocidad", op.velocidad, [[0, "La del estilo"], [-1, "Más lenta"], [1, "Más rápida"]], (v) => (op.velocidad = +v)),
      lista("Cantidad de notas", op.notas, [[0, "La del estilo"], [-1, "Menos notas"], [1, "Más notas"]], (v) => (op.notas = +v)),
      lista("Tono", op.tonica ?? "", [["", "Al azar"], ...NOMBRES.map((n, i) => [i, n])], (v) => (op.tonica = v === "" ? null : +v)),
      lista("Escala", op.escala ?? "", [["", "La del estilo"], ["mayor", "Mayor"], ["menor", "Menor"], ["dórica", "Dórica"]], (v) => (op.escala = v || null)))),
    lanzar, res,
    pie(el("button", { type: "button", class: "btn", onclick: cerrar }, "Cerrar"))));
}
$("#b-generar").onclick = abrirGenerador;

// ---------- Primeros pasos ----------
function primerosPasos() {
  const leccion = (tit, txt, boton, accion) => el("div", { class: "lecc" }, el("b", {}, tit), el("div", { html: txt }),
    boton ? el("div", { style: "margin-top:8px" }, el("button", { class: "btn peq primario", onclick: () => { cerrar(); accion(); } }, boton)) : null);
  dialogo(el("h3", {}, "Primeros pasos"),
    el("p", { class: "suave", style: "margin-top:0", html: 'Cinco lecciones de un par de minutos. No hace falta saber música: todo se puede deshacer con ↶. Para todo lo demás, la <a href="guia-componer.html" target="_blank" rel="noopener">guía de Componer</a>.' }),
    leccion("1. Tu primera melodía", "Cada voz del chip toca una nota cada vez. Elige una voz arriba, pulsa en la rejilla para poner notas (cada fila es un instante; las columnas más marcadas son los tiempos) y dale a <b>▶ Sección</b>. Las filas oscuras son notas que no pegan con la escala elegida.", "Empezar en una Game Boy", () => { abrir(nuevaCancion("gb"), "Pon unas notas en «Pulso 1» y dale a «▶ Sección»."); }),
    leccion("2. Tu primer ritmo", "En modo <b>Batería</b> cada fila es un golpe: bombo, caja, charles… Un ritmo básico: bombo en las filas 1 y 9, caja en la 5 y la 13, y charles en todas las impares.", "Ponerme ese ritmo", () => {
      abrir(nuevaCancion("gb"), "Este es el ritmo de la lección: cámbialo a tu gusto.");
      vozSel = 3; apuntar(); const ks = kit(3), p = pistaDe(3), K = (n) => ks.find((k) => k.x.nombre === n);
      for (let f = 0; f < C.filas; f++) { const m = f % 16; const k = m === 0 || m === 8 ? K("Bombo") : m === 4 || m === 12 ? K("Caja") : m % 2 === 0 ? K("Charles cerrado") : null; if (k) p[f] = { n: k.x.nota, i: k.i }; }
      cambio(); tocar("bloque");
    }),
    leccion("3. Tu primer acorde", "Los chips tienen pocas voces, así que los acordes se tocan como <b>arpegio</b>: las notas del acorde, una tras otra, muy deprisa. Elige el instrumento «Acorde mayor» o «Acorde menor», o selecciona una nota y ponle «Arpegio».", null),
    leccion("4. El truco del pulso del SID", "En el Commodore 64, la onda de pulso puede cambiar de anchura mientras suena: es lo que da vida al «Solista». En una canción de C64, elige ese instrumento y pulsa <b>Ajustar el sonido</b> para cambiar el «Movimiento del pulso».", "Probar en un C64", () => { abrir(nuevaCancion("sid"), "Elige «Solista» y pon una nota larga para oír cómo se mueve el pulso."); }),
    leccion("5. Percusión con ruido", "El ruido es el material de la batería: corto y agudo es un charles, largo es un platillo. En el C64 y el Amstrad no hay voz de ruido aparte, así que los músicos mezclaban batería y notas en una misma voz. Escúchalo en la plantilla «Bajo de Commodore a lo Hubbard».", "Abrir la plantilla", () => { const p = PLANTILLAS.find((x) => x.id === "sid-hubbard"); abrir(p.crear(), "Fíjate en la Voz 3: bombo, caja y acordes en la misma voz."); }),
    pie(el("button", { class: "btn", onclick: cerrar }, "Cerrar")));
}
$("#b-pasos").onclick = primerosPasos;

// ---------- Ajustar el sonido de un instrumento ----------
function editarInstrumento(i) {
  const x = instDe(i); if (!x) return;
  const oirlo = () => oirUn(vozSel, x.tipo === "bateria" ? x.nota : 48 + (C.maquina === "gb" && vozSel === 2 ? 0 : 12), i, 15, 700);
  let tPrueba = null;
  const tocado = () => { enviarCancion(); guardar(); clearTimeout(tPrueba); tPrueba = setTimeout(oirlo, 120); };
  const ctl = (nombre, min, max, paso, valor, fmt, alCambiar) => {
    const out = el("output", {}, fmt(valor));
    const r = el("input", { type: "range", min, max, step: paso, value: valor, oninput: (e) => { const v = +e.target.value; out.textContent = fmt(v); alCambiar(v); tocado(); } });
    return el("div", { class: "ctl" }, el("span", {}, nombre), r, out);
  };
  const sel_ = (nombre, opciones, valor, alCambiar) => el("div", { class: "ctl" }, el("span", {}, nombre),
    el("select", { style: "grid-column: span 2", onchange: (e) => { alCambiar(e.target.value); tocado(); refrescar(); } }, opciones.map(([t, v]) => el("option", { value: v, selected: String(v) === String(valor) }, t))));
  const num = (v) => String(v), pct = (v) => Math.round(v / 40.95) + " %";
  const bateria = x.tipo === "bateria";
  const cuerpo = el("div");
  const vib = () => [
    ctl("Vibrato", 0, 1, 0.05, x.vib?.prof ?? 0, (v) => v ? v.toFixed(2) : "no", (v) => { if (!v) delete x.vib; else x.vib = { vel: 0.7, ret: 10, ...(x.vib || {}), prof: v }; }),
  ];
  function refrescar() {
    cuerpo.innerHTML = "";
    cuerpo.append(el("div", { class: "ctl" }, el("span", {}, "Nombre"), el("input", { type: "text", value: x.nombre, style: "grid-column: span 2", oninput: (e) => { x.nombre = e.target.value; guardar(); } })));
    if (C.maquina === "sid") {
      if (!bateria && (x.onda?.v?.length || 1) <= 2) {
        const actual = x.onda?.v?.[x.onda.v.length - 1] ?? 0x40;
        cuerpo.append(sel_("Forma de onda", [["Triángulo", 0x10], ["Sierra", 0x20], ["Pulso", 0x40], ["Ruido", 0x80]], actual, (v) => { x.onda = { v: [+v] }; if (+v === 0x40 && !x.pulso) x.pulso = { ini: 0x800, vel: 0 }; }));
      }
      const [ad, sr] = x.adsr || [0x09, 0x00];
      const setA = (k, v) => { const a = x.adsr || [0x09, 0]; const vals = [a[0] >> 4, a[0] & 15, a[1] >> 4, a[1] & 15]; vals[k] = v; x.adsr = [(vals[0] << 4) | vals[1], (vals[2] << 4) | vals[3]]; };
      cuerpo.append(
        ctl("Ataque", 0, 15, 1, ad >> 4, num, (v) => setA(0, v)), ctl("Caída", 0, 15, 1, ad & 15, num, (v) => setA(1, v)),
        ctl("Sostenido", 0, 15, 1, sr >> 4, num, (v) => setA(2, v)), ctl("Relajación", 0, 15, 1, sr & 15, num, (v) => setA(3, v)));
      if (x.pulso || (x.onda?.v || []).some((w) => w & 0x40)) {
        x.pulso = x.pulso || { ini: 0x800, vel: 0 };
        cuerpo.append(ctl("Ancho del pulso", 64, 4032, 32, x.pulso.ini, pct, (v) => { x.pulso.ini = v; }),
          ctl("Movimiento del pulso", 0, 96, 1, x.pulso.vel || 0, (v) => v ? String(v) : "quieto", (v) => { x.pulso.vel = v; x.pulso.min = x.pulso.min ?? 0x200; x.pulso.max = x.pulso.max ?? 0xE00; }));
      }
      if (!bateria) {
        const fl = x.filtro;
        cuerpo.append(sel_("Filtro", [["Sin filtro", ""], ["Deja los graves", "lp"], ["Deja los medios", "bp"], ["Deja los agudos", "hp"]], fl?.modo || "", (v) => { x.filtro = v ? { corte: 800, vel: 0, reso: 8, min: 0, max: 2047, ...(x.filtro || {}), modo: v } : null; if (!v) delete x.filtro; }));
        if (fl) cuerpo.append(
          ctl("Corte", 0, 2047, 1, fl.corte, num, (v) => { fl.corte = v; }),
          ctl("Resonancia", 0, 15, 1, fl.reso ?? 8, num, (v) => { fl.reso = v; }),
          ctl("Movimiento del filtro", -60, 60, 1, fl.vel || 0, (v) => v ? (v > 0 ? "se abre " : "se cierra ") + Math.abs(v) : "quieto", (v) => { fl.vel = v; }));
        cuerpo.append(...vib());
        cuerpo.append(el("label", { class: "chk", style: "margin-top:6px" }, el("input", { type: "checkbox", checked: x.dureza !== false, onchange: (e) => { x.dureza = e.target.checked; tocado(); } }), "Ataque limpio (reinicio duro antes de cada nota)"));
      }
    } else if (C.maquina === "ay") {
      if (!bateria) cuerpo.append(sel_("Sonido", [["Tono", 1], ["Ruido", 2], ["Tono y ruido", 3], ["Zumbador", 4], ["Zumbador con tono", 5]], x.onda?.v?.[0] ?? 1, (v) => { x.onda = { v: [+v] }; if (+v >= 4) x.forma = x.forma ?? 8; }));
      if ((x.onda?.v?.[0] ?? 1) < 4) {
        const vv = x.vol?.v || [15];
        const p = x._ay || { ini: vv[0], sus: vv[vv.length - 1], caida: Math.max(0, vv.length - 1) };
        const rehacerVol = () => { x._ay = p; x.vol = { v: p.caida ? Array.from({ length: p.caida + 1 }, (_, k) => Math.round(p.ini + (p.sus - p.ini) * k / p.caida)) : [p.ini] }; };
        cuerpo.append(
          ctl("Volumen inicial", 0, 15, 1, p.ini, num, (v) => { p.ini = v; rehacerVol(); }),
          ctl("Caída (fotogramas)", 0, 50, 1, p.caida, num, (v) => { p.caida = v; rehacerVol(); }),
          ctl("Sostenido", 0, 15, 1, p.sus, num, (v) => { p.sus = v; rehacerVol(); }),
          ctl("Relajación (fotogramas)", 0, 50, 1, x.suelta || 0, (v) => v ? String(v) : "corta", (v) => { x.suelta = v; }));
        if ((x.onda?.v || [1]).some((w) => w & 2)) cuerpo.append(ctl("Ruido (grave → agudo)", 0, 31, 1, 31 - (x.ruido?.v?.[0] ?? 8), num, (v) => { x.ruido = { v: [31 - v] }; }));
      } else cuerpo.append(sel_("Forma del zumbador", [["Sierra que baja", 8], ["Sierra que sube", 12], ["Triángulo", 10], ["Triángulo invertido", 14]], x.forma ?? 8, (v) => { x.forma = +v; }));
      if (!bateria) cuerpo.append(...vib());
    } else {
      const canal = x.canal || "pulso";
      if (canal === "pulso") {
        if (!bateria && (x.onda?.v?.length || 1) === 1) cuerpo.append(sel_("Ciclo de trabajo", [["12,5 % (fino)", 0], ["25 %", 1], ["50 % (cuadrada)", 2], ["75 %", 3]], x.onda?.v?.[0] ?? 2, (v) => { x.onda = { v: [+v] }; }));
      }
      if (canal === "onda") {
        const cv = el("canvas", { id: "dibujo" });
        const pintar = () => { const w = cv.clientWidth || 460, h = 120, g = lienzo(cv, w, h); g.clearRect(0, 0, w, h); const bw = w / 32; (x.ondaGB || TRIANGULO).forEach((v, k) => { g.fillStyle = color(i); g.fillRect(k * bw + 1, h - (v + 1) / 16 * h, bw - 2, (v + 1) / 16 * h); }); };
        // Al arrastrar deprisa se rellenan los pasos intermedios, para que el trazo no deje huecos.
        let previo = null;
        const dibuja = (e) => {
          const r = cv.getBoundingClientRect();
          const k = Math.max(0, Math.min(31, Math.floor((e.clientX - r.left) / r.width * 32)));
          const v = Math.max(0, Math.min(15, Math.round((1 - (e.clientY - r.top) / r.height) * 15)));
          x.ondaGB = [...(x.ondaGB || TRIANGULO)];
          if (previo && previo.k !== k) { const paso = k > previo.k ? 1 : -1; for (let j = previo.k; j !== k; j += paso) x.ondaGB[j] = Math.round(previo.v + (v - previo.v) * (j - previo.k) / (k - previo.k)); }
          x.ondaGB[k] = v; previo = { k, v }; pintar();
        };
        cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); previo = null; dibuja(e); cv.onpointermove = dibuja; });
        cv.addEventListener("pointerup", () => { cv.onpointermove = null; tocado(); });
        cuerpo.append(el("p", { style: "margin:8px 0 4px" }, "Dibuja la onda con el ratón o el dedo (32 pasos, 16 alturas):"), cv,
          el("div", { style: "display:flex;gap:6px;margin:6px 0;flex-wrap:wrap" }, [["Triángulo", TRIANGULO], ["Sierra", SIERRA_GB], ["Seno", SENO_GB], ["Cuadrada", CUADRADA_GB]].map(([t, o]) => el("button", { class: "btn peq", onclick: () => { x.ondaGB = [...o]; pintar(); tocado(); } }, t))));
        requestAnimationFrame(pintar);
        cuerpo.append(sel_("Volumen", [["100 %", 15], ["50 %", 8], ["25 %", 3]], x.vol?.v?.[0] ?? 15, (v) => { x.vol = { v: [+v] }; }));
      } else {
        const env = x.env || [12, 0, 0];
        cuerpo.append(ctl("Volumen", 1, 15, 1, env[0], num, (v) => { x.env = [v, env[1], env[2]]; env[0] = v; }),
          ctl("Caída", 0, 7, 1, env[2], (v) => (v ? (v < 3 ? "rápida " : v < 6 ? "media " : "lenta ") + v : "no se apaga"), (v) => { x.env = [env[0], 0, v]; env[2] = v; }));
        if (canal === "ruido") {
          const r0 = x.ruido?.v?.[0] ?? 0x40;
          cuerpo.append(sel_("Tipo de ruido", [["Muy grave", 0x70], ["Grave", 0x60], ["Medio", 0x40], ["Medio agudo", 0x22], ["Agudo", 0x11], ["Muy agudo", 0x00]], r0 & 0xF7, (v) => { x.ruido = { v: [(+v) | (r0 & 8)] }; }),
            el("label", { class: "chk" }, el("input", { type: "checkbox", checked: !!(r0 & 8), onchange: (e) => { const b = (x.ruido?.v?.[0] ?? 0x40) & 0xF7; x.ruido = { v: [b | (e.target.checked ? 8 : 0)] }; tocado(); } }), "Metálico (ruido corto, con tono)"));
        }
      }
      if (!bateria && canal !== "ruido") cuerpo.append(...vib());
    }
  }
  refrescar();
  const fab = FABRICA[C.maquina].find((y) => y.nombre === x.nombre && (y.canal || "") === (x.canal || ""));
  apuntar();
  dialogo(el("h3", {}, "Ajustar el sonido"), el("p", { class: "suave", style: "margin-top:0" }, x.desc || "Cambia los controles y escucha el resultado al momento."), cuerpo,
    pie(fab ? el("button", { class: "btn", onclick: () => { Object.keys(x).forEach((k) => delete x[k]); Object.assign(x, copia(fab)); tocado(); refrescar(); } }, "Volver al original") : null,
      el("button", { class: "btn", onclick: oirlo }, "▶ Oír"),
      el("button", { class: "btn primario", onclick: () => { cerrar(); cambio(); } }, "Hecho")));
}
dlg.addEventListener("close", () => { pintarTodo(); });

// ---------- Sincronización con tu cuenta (la misma que el reproductor) ----------
const sync = (() => {
  const VER = "10.12.2", BASE = "https://www.gstatic.com/firebasejs/" + VER + "/";
  let fb = null, uid = null, email = "", estado = "off", msg = "", remoto = {}, t = null, pendientes = new Set();
  const config = () => { try { return JSON.parse(localStorage.getItem("sid:fbconfig") || "null") || JSON.parse(localStorage.getItem("marasmo:fbconfig") || "null"); } catch (e) { return null; } };
  const poner = (e, m) => { estado = e; msg = m || ""; if (C) pintarGuardado(); };
  const ref = () => fb.F.doc(fb.db, "users", uid, "sid", "canciones");
  async function arrancar() {
    const cfg = config(); if (!cfg) return;
    poner("conectando");
    try {
      const m = await Promise.all([import(BASE + "firebase-app.js"), import(BASE + "firebase-auth.js"), import(BASE + "firebase-firestore.js")]);
      const app = m[0].initializeApp(cfg);
      fb = { Au: m[1], F: m[2], auth: m[1].getAuth(app), db: m[2].getFirestore(app) };
    } catch (e) { return poner("error", "no se ha podido cargar Firebase"); }
    fb.Au.onAuthStateChanged(fb.auth, (u) => {
      uid = u ? u.uid : null; email = u ? u.email || "" : "";
      if (!u) return poner("fuera");
      fb.F.onSnapshot(ref(), (snap) => {
        remoto = snap.exists() ? snap.data() : {};
        const loc = todas(); let traer = false;
        for (const [id, r] of Object.entries(remoto)) {
          const l = loc[id];
          if (r.borrada) { if (l && (l.cambiada || 0) <= r.ts) { delete loc[id]; traer = true; } continue; }
          if (!l || (l.cambiada || 0) < r.ts) { try { loc[id] = JSON.parse(r.d); traer = true; } catch (e) {} }
        }
        for (const [id, l] of Object.entries(loc)) if (!remoto[id] || remoto[id].ts < (l.cambiada || 0)) pendientes.add(id);
        if (traer && document.body.classList.contains("inicio")) { guardarTodas(loc); mostrarInicio(); }
        else if (traer) { guardarTodas(loc); if (loc[C.id] && JSON.stringify(loc[C.id]) !== JSON.stringify(C) && !pos.tocando) { C = migrar(loc[C.id]); enviarCancion(); pintarTodo(); } }
        if (pendientes.size) api.subir();
        poner("ok");
      }, (e) => poner("error", e.code === "permission-denied" ? "Firestore ha rechazado el acceso" : e.message || String(e)));
    });
  }
  const api = {
    arrancar,
    subir(id) {
      if (id) pendientes.add(id);
      if (!uid || !fb) return;
      clearTimeout(t);
      t = setTimeout(async () => {
        const loc = todas(), datos = {};
        for (const k of pendientes) { if (loc[k]) datos[k] = { ts: loc[k].cambiada || Date.now(), d: JSON.stringify(loc[k]) }; }
        pendientes.clear();
        if (!Object.keys(datos).length) return;
        try { await fb.F.setDoc(ref(), datos, { merge: true }); } catch (e) { poner("error", e.message || String(e)); }
      }, 1500);
    },
    async borrar(id) { if (!uid || !fb) return; try { await fb.F.setDoc(ref(), { [id]: { ts: Date.now(), borrada: true } }, { merge: true }); } catch (e) {} },
    estado: () => ({ estado, msg, email }),
  };
  return api;
})();

// ---------- Modo tracker ----------
function silenciar(m) { C.silencios = m; mandar({ t: "silenciar", m }); guardar(); pintarTodo(); }
const app = {
  get C() { return C; }, set C(v) { C = v; },
  get ordenSel() { return ordenSel; }, set ordenSel(v) { ordenSel = v; },
  get pos() { return pos; },
  el, $, esc, apuntar, cambio, guardar, enviarCancion, oir, soltar, oirUn, tocar, parar, mandar, mascara, silenciar, letras, limpiarPatrones, vacia,
  instDe, color, aviso, dialogo, cerrar, pie, lienzo, editarInstrumento, instVoz, historia: () => historia,
};
const trk = iniciarTracker(app);
function ponerModo(tracker) {
  document.body.classList.toggle("tracker", tracker);
  localStorage.setItem("componer:modo", tracker ? "tracker" : "guiado");
  $("#b-modo").textContent = tracker ? "Modo guiado" : "Modo tracker";
  $("#b-modo").title = tracker ? "Volver a la rejilla de notas" : "Ver la canción como en un tracker clásico, con comandos y tablas";
  if (tracker && tactil() && !matchMedia("(min-width: 900px)").matches) aviso("El modo tracker está pensado para escribir con teclado. En el móvil es más cómodo el modo guiado.", 6000);
  pintarTodo();
  if (tracker) trk.mostrar(); else centrar();
}
$("#b-modo").onclick = () => ponerModo(!modoTracker());

// ---------- Teclado MIDI ----------
let midi = null;
$("#b-midi").onclick = async () => {
  if (midi) { midi.inputs.forEach((i) => (i.onmidimessage = null)); midi = null; $("#b-midi").classList.remove("on"); return aviso("Teclado MIDI desconectado."); }
  if (!navigator.requestMIDIAccess) return aviso("Este navegador no puede usar teclados MIDI (Safari y el iPhone no lo permiten). Prueba con Chrome, Edge o Firefox.", 6000);
  try { midi = await navigator.requestMIDIAccess(); } catch (e) { return aviso("No se ha dado permiso para usar el teclado MIDI."); }
  const enganchar = () => midi.inputs.forEach((i) => (i.onmidimessage = alMidi));
  enganchar(); midi.onstatechange = enganchar;
  $("#b-midi").classList.add("on");
  aviso(midi.inputs.size ? `Teclado MIDI conectado (${[...midi.inputs.values()].map((i) => i.name).join(", ")}).` : "Permiso concedido. Conecta el teclado MIDI y toca: se detecta solo.", 5000);
};
function alMidi(ev) {
  if (document.body.classList.contains("inicio")) return;
  const [st, n, vel] = ev.data, tipo = st & 0xF0;
  if (tipo !== 0x90 && tipo !== 0x80) return;
  const on = tipo === 0x90 && vel > 0;
  const nota = Math.max(0, Math.min(95, n - 12));   // MIDI 60 (Do central) = Do4
  if (modoTracker()) return trk.notaExterna(nota, vel, on);
  if (on) pulsar("midi" + n, nota, instVoz()); else levantar("midi" + n);
}

// ---------- Dentro del reproductor ----------
// En la pestaña ♫ Componer del reproductor, esta página va dentro de un marco: sobran la flecha y
// el logotipo, la guía se abre en la ventana entera y, al cambiar de pestaña, se para la música.
const dentro = new URLSearchParams(location.search).has("dentro") && window.top !== window.self;
if (dentro) {
  document.body.classList.add("dentro");
  $("header a[href='guia-componer.html']").target = "_top";
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data) return;
    // «Editar» desde el reproductor: abre esa canción.
    if (e.data.t === "abrir") { const c = todas()[e.data.id]; if (c && (!C || c.id !== C.id)) abrir(c, `«${c.titulo || "Sin título"}» abierta.`); return; }
    if (e.data.t !== "parar") return;
    if (prueba && dlg.open) cerrar();
    if (pos.tocando) parar();
    for (const k of [...teclasPulsadas.keys()]) levantar(k);
    if (ctx && ctx.state === "running") ctx.suspend();
  });
}

// ---------- Bienvenida ----------
// La primera vez (o si no queda ninguna canción) Componer no abre nada: enseña qué es y tres caminos.
// No se guarda ninguna canción hasta que se elige uno.
function mostrarInicio() {
  if (pos.tocando) parar();
  document.body.classList.add("inicio");
  const cont = $("#inicio"); cont.hidden = false; cont.innerHTML = "";
  const tarjeta = (titulo, texto, accion, etiqueta) => el("button", { class: "tarjeta", onclick: accion }, etiqueta ? el("span", { class: "etq" }, etiqueta) : null, el("b", {}, titulo), el("small", {}, texto));
  const empezar = (m, v) => () => abrir(nuevaCancion(m, v), "Canción nueva. Pulsa en la rejilla para poner la primera nota.");
  const mias = Object.values(todas()).filter((c) => c && !c.borrada).sort((a, z) => (z.cambiada || 0) - (a.cambiada || 0));
  $("#b-mis").style.display = mias.length ? "" : "none";
  cont.append(...[
    el("h2", { html: "<span>♫</span> Haz tu propia música de chip" }),
    el("p", { class: "lema" }, "Escribe canciones para el Commodore 64, el Amstrad CPC, el ZX Spectrum, el Atari ST y la Game Boy, que suenan en sus chips de sonido. No hace falta saber música: todo se puede deshacer y se guarda solo."),
    mias.length ? el("div", {}, el("h3", {}, "Seguir con tus canciones"),
      el("div", { class: "tarjetas" }, mias.slice(0, 3).map((c) => tarjeta(c.titulo || "Sin título", NOMBRE_MAQ[c.maquina] + " · " + fecha(c.cambiada || c.creada), () => abrir(c)))),
      mias.length > 3 ? el("div", { class: "otras" }, el("button", { class: "btn peq", onclick: misCanciones }, `Ver las ${mias.length}`)) : null) : null,
    el("h3", {}, "Empezar una canción"),
    el("div", { class: "tarjetas" },
      tarjeta("Game Boy", "Cuatro voces: dos de pulso, una de onda y una de ruido solo para la batería. La más fácil.", empezar("gb", 0), "Para empezar"),
      tarjeta("Commodore 64", "Tres voces del chip SID, con filtro y ondas que cambian: el sonido más rico.", empezar("sid", 0)),
      tarjeta("Amstrad CPC", "Tres voces cuadradas y el bajo zumbador del chip AY.", empezar("ay", 0))),
    el("div", { class: "otras" }, "También:",
      el("button", { class: "btn peq", onclick: empezar("ay", 1) }, "ZX Spectrum 128"),
      el("button", { class: "btn peq", onclick: empezar("ay", 2) }, "Atari ST"),
      el("button", { class: "btn peq", onclick: empezar("sid", 1) }, "Commodore 64 con SID 8580")),
    el("h3", {}, "Que la componga la app"),
    el("div", { class: "tarjetas" }, tarjeta("🎲 Generar una melodía", "Elige estilo, sonido y duración, y escucha una melodía nueva cada vez. Puedes descargarla o abrirla para cambiarla.", abrirGenerador)),
    el("h3", {}, "Partir de una plantilla"),
    el("div", { class: "tarjetas" }, PLANTILLAS.map((p) => tarjeta(p.nombre, NOMBRE_MAQ[p.maquina] + ". " + p.desc, () => abrir(p.crear(), `«${p.nombre}» abierta. Pulsa «▶ Canción» para oírla.`)))),
    el("h3", {}, "Aprender"),
    el("div", { class: "tarjetas" },
      tarjeta("Primeros pasos", "Cinco lecciones de un par de minutos: melodía, ritmo, acordes, el pulso del C64 y la percusión.", primerosPasos),
      el("a", { class: "tarjeta", href: "guia-componer.html#minimo", target: dentro ? "_top" : null, style: "text-decoration:none" }, el("b", {}, "Lo mínimo para empezar"), el("small", {}, "La primera página de la guía de Componer: tu primera canción en cinco minutos.")))].filter(Boolean));
  window.scrollTo(0, 0);
}
function quitarInicio() { document.body.classList.remove("inicio"); $("#inicio").hidden = true; $("#b-mis").style.display = ""; }

// ---------- Arranque ----------
async function arrancar() {
  $("#osc").checked = localStorage.getItem("componer:osc") === "1";
  document.body.classList.toggle("osc", $("#osc").checked);
  let c = null, msg = null;
  if (location.hash.startsWith("#c=")) {
    try { c = desdeCompartido(await descomprimir(location.hash.slice(3))); msg = `«${c.titulo}» abierta desde un enlace y guardada en tus canciones.`; }
    catch (e) { msg = "El enlace no contiene una canción válida."; }
    history.replaceState(null, "", location.pathname + location.search);
  }
  const pedida = new URLSearchParams(location.search).get("abrir");
  if (!c && pedida && todas()[pedida]) c = todas()[pedida];
  if (!c) { const t = todas(), id = localStorage.getItem(ACTUAL); c = t[id] || Object.values(t).sort((a, z) => (z.cambiada || 0) - (a.cambiada || 0))[0]; }
  const inicio = !c;
  // Sin canciones: una canción en blanco por debajo (para que todo funcione), sin guardar, y la bienvenida encima.
  C = migrar(c || nuevaCancion("gb")); if (!C.porVoz) C.porVoz = [];
  ponerModo(!inicio && localStorage.getItem("componer:modo") === "tracker"); pintarOctava();
  if (inicio) mostrarInicio();
  else guardar(true);
  if (msg) aviso(msg, 6000);
  sync.arrancar();
}
arrancar();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
