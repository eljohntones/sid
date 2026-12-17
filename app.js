// Reproductor SID: catálogo de la HVSC, búsqueda, favoritos y reproducción.
const HVSC = "https://www.hvsc.c64.org/download/C64Music";
const CATALOGO = HVSC + "/DOCUMENTS/Songlengths.md5";
const RATE = 44100, BLOQUE = 22050, ADELANTO = 3, DURACION_DEF = 180, MAX_RES = 300;

const $ = (id) => document.getElementById(id);
const leer = (k, d) => { try { const v = JSON.parse(localStorage.getItem("sid:" + k)); return v == null ? d : v; } catch (e) { return d; } };
const guardar = (k, v) => { try { localStorage.setItem("sid:" + k, JSON.stringify(v)); } catch (e) {} };
const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

// ---------- Catálogo ----------
let paths = [], lens = [], claves = [], porRuta = new Map(), porMd5 = new Map();
const ajustes = Object.assign({ motor: "residfp", modelo: "auto" }, leer("ajustes", {}));
let favs = leer("favs", []);            // [{p, s}] p = ruta HVSC o "local:nombre"
const locales = new Map();              // nombre -> bytes de archivos abiertos del dispositivo

function nombrePersona(n) {
  const partes = n.split("_");
  return partes.length === 2 ? partes[1] + " " + partes[0] : partes.join(" ");
}
function autorDe(p) {
  if (p.startsWith("local:")) return "Archivo de tu dispositivo";
  const s = p.split("/");
  if (s[1] === "MUSICIANS") return nombrePersona(s[3] || "");
  return ({ GAMES: "Juegos", DEMOS: "Demos" }[s[1]] || s[1]) + (s.length > 3 ? " · " + s.slice(2, -1).join(" / ").replace(/_/g, " ") : "");
}
function tituloDe(p) { return p.split("/").pop().replace(/^local:/, "").replace(/\.sid$/i, "").replace(/_/g, " "); }
function duracion(p, song, md5) {
  let i = porRuta.get(p); if (i == null && md5) i = porMd5.get(md5); if (i == null) return null;
  const t = lens[i].split(" ")[song - 1]; if (!t) return null;
  const m = /^(\d+):(\d+)(?:\.(\d+))?/.exec(t); if (!m) return null;
  return +m[1] * 60 + +m[2] + (m[3] ? +("0." + m[3]) : 0);
}
function subtemas(p) { const i = porRuta.get(p); return i == null ? 0 : lens[i].split(" ").length; }

function procesar(txt) {
  const P = [], L = [], M = []; let ruta = null;
  for (const linea of txt.split(/\r?\n/)) {
    if (linea.startsWith("; /")) ruta = linea.slice(2).trim();
    else if (ruta && linea.indexOf("=") === 32) { P.push(ruta); M.push(linea.slice(0, 32)); L.push(linea.slice(33).trim()); ruta = null; }
  }
  paths = P; lens = L; porRuta = new Map(P.map((p, i) => [p, i])); porMd5 = new Map(M.map((m, i) => [m, i]));
  claves = P.map((p) => norm(tituloDe(p) + " " + autorDe(p) + " " + p.replace(/_/g, " ")));
}

async function cargarCatalogo() {
  const estado = $("estado");
  let cache = null; try { cache = await caches.open("sid-hvsc"); } catch (e) {}
  const guardada = cache && await cache.match(CATALOGO);
  if (guardada) {
    procesar(await guardada.text()); listo();
    const edad = Date.now() - (+guardada.headers.get("x-guardado") || 0);
    if (edad < 7 * 864e5) return;
  } else estado.textContent = "Descargando el catálogo de la HVSC…";
  try {
    const r = await fetch(CATALOGO, { cache: "no-cache" });
    if (!r.ok) throw new Error("el servidor respondió " + r.status);
    const txt = await r.text();
    if (cache) await cache.put(CATALOGO, new Response(txt, { headers: { "x-guardado": String(Date.now()) } }));
    procesar(txt); listo();
  } catch (e) {
    if (guardada) return;
    estado.innerHTML = "";
    $("aviso").hidden = false;
    $("aviso").innerHTML = "<b>No se ha podido descargar el catálogo de la HVSC.</b> " +
      "Puede que no haya conexión o que el servidor no deje a otras webs descargar sus archivos (" + esc(e.message || e) + "). " +
      "Mientras tanto puedes abrir archivos .sid de tu dispositivo.";
  }
}
function listo() {
  $("estado").textContent = paths.length.toLocaleString("es-ES") + " temas de la HVSC";
  $("aviso").hidden = true;
  pintar();
}

// ---------- Listas ----------
let vista = leer("vista", "buscar"), carpeta = "/", ultimaLista = [];
function fila(p, song, i) {
  const fav = favs.some((f) => f.p === p && (f.s || 0) === (song || 0));
  const n = song ? null : subtemas(p);
  const d = duracion(p, song || 1);
  const sonando = actual && actual.p === p && (!song || actual.song === song);
  return `<li class="tema${sonando ? " on" : ""}" data-i="${i}">
    <button class="play" data-i="${i}" aria-label="Reproducir">${sonando && reproduciendo ? "❚❚" : "▶"}</button>
    <div class="txt" data-i="${i}"><b>${esc(tituloDe(p))}${song ? " · tema " + song : ""}</b><small>${esc(autorDe(p))}${n > 1 ? " · " + n + " temas" : ""}${d ? " · " + mmss(d) : ""}</small></div>
    <button class="estrella${fav ? " si" : ""}" data-fav="${i}" aria-label="Favorito">${fav ? "★" : "☆"}</button></li>`;
}
function pintarLista(items, vacio) {
  ultimaLista = items;
  $("lista").innerHTML = items.length ? items.map((it, i) => fila(it.p, it.s, i)).join("") : `<li class="vacio">${vacio}</li>`;
}
function pintar() {
  document.querySelectorAll("#vistas button").forEach((b) => b.classList.toggle("on", b.dataset.v === vista));
  $("buscador").hidden = vista !== "buscar";
  $("ruta").hidden = vista !== "explorar";
  if (vista === "buscar") {
    const q = norm($("q").value.trim());
    if (!paths.length) return pintarLista([], "El catálogo aún no está disponible.");
    if (q.length < 2) return pintarLista([], "Escribe un título, un músico o un juego. Por ejemplo: <i>Hubbard</i>, <i>Commando</i> o <i>Last Ninja</i>.");
    const pal = q.split(/\s+/), res = [];
    for (let i = 0; i < claves.length && res.length < MAX_RES; i++) if (pal.every((w) => claves[i].includes(w))) res.push({ p: paths[i] });
    return pintarLista(res, "Nada con eso.");
  }
  if (vista === "explorar") return pintarCarpeta();
  if (vista === "favoritos") return pintarLista(favs.slice(), "Todavía no tienes favoritos. Pulsa la estrella de cualquier tema.");
  if (vista === "locales") {
    pintarLista([...locales.keys()].map((n) => ({ p: "local:" + n })), "Aquí suenan los archivos .sid que tengas en tu dispositivo.");
    $("lista").insertAdjacentHTML("afterbegin", `<li class="accion"><button class="icono" data-abrir>Abrir archivos .sid…</button></li>`);
  }
}
function pintarCarpeta() {
  const partes = carpeta.split("/").filter(Boolean);
  const nombres = { MUSICIANS: "Músicos", GAMES: "Juegos", DEMOS: "Demos" };
  $("ruta").innerHTML = `<button data-c="/">HVSC</button>` + partes.map((s, i) =>
    ` › <button data-c="/${partes.slice(0, i + 1).join("/")}/">${esc(nombres[s] || (partes[0] === "MUSICIANS" && i === 2 ? nombrePersona(s) : s.replace(/_/g, " ")))}</button>`).join("");
  if (!paths.length) return pintarLista([], "El catálogo aún no está disponible.");
  const dirs = new Map(), temas = [];
  for (const p of paths) {
    if (!p.startsWith(carpeta)) continue;
    const resto = p.slice(carpeta.length), k = resto.indexOf("/");
    if (k < 0) temas.push({ p }); else { const d = resto.slice(0, k); dirs.set(d, (dirs.get(d) || 0) + 1); }
  }
  ultimaLista = temas;
  const enMusicos = carpeta.startsWith("/MUSICIANS/") && partes.length === 2;
  const htmlDirs = [...dirs.keys()].sort((a, b) => a.localeCompare(b)).map((d) =>
    `<li class="dir" data-c="${esc(carpeta + d + "/")}"><span>📁</span><div class="txt"><b>${esc(nombres[d] || (enMusicos ? nombrePersona(d) : d.replace(/_/g, " ")))}</b><small>${dirs.get(d).toLocaleString("es-ES")} ${dirs.get(d) === 1 ? "tema" : "temas"}</small></div></li>`).join("");
  $("lista").innerHTML = htmlDirs + temas.map((t, i) => fila(t.p, null, i)).join("");
}

// ---------- Audio ----------
const worker = new Worker("worker.js", { type: "module" });
let ctx = null, salida = null, audioEl = null;
let gen = 0, actual = null, cola = [], posCola = -1, reproduciendo = false;
let fuentes = [], tramos = [], siguienteAt = 0, generado = 0, pedidos = 0, fin = false, durActual = DURACION_DEF, lento = 0;

function prepararAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  salida = ctx.createGain(); salida.gain.value = 0.9;
  // En el móvil el sonido pasa por un elemento <audio>: así sigue sonando con la
  // pantalla apagada y aparecen los controles en la pantalla de bloqueo.
  const movil = /Android|iPhone|iPad/i.test(navigator.userAgent);
  if (movil && ctx.createMediaStreamDestination) {
    const dest = ctx.createMediaStreamDestination();
    salida.connect(dest);
    audioEl = new Audio(); audioEl.srcObject = dest.stream;
    audioEl.play().catch(() => { salida.disconnect(); salida.connect(ctx.destination); audioEl = null; });
  } else salida.connect(ctx.destination);
}

function pararFuentes() {
  fuentes.forEach((f) => { try { f.onended = null; f.stop(); } catch (e) {} });
  fuentes = []; tramos = []; pedidos = 0;
}
function posicion() {
  if (!ctx || !tramos.length) return generado ? Math.min(generado / RATE, durActual) : 0;
  const t = ctx.currentTime;
  for (let i = tramos.length - 1; i >= 0; i--) if (t >= tramos[i].at) return Math.min(tramos[i].off + Math.min(t - tramos[i].at, tramos[i].dur), durActual);
  return tramos[0].off;
}
function pedir() {
  if (!actual || fin) return;
  while (pedidos < 2 && (siguienteAt - ctx.currentTime) + pedidos * BLOQUE / RATE < ADELANTO) {
    pedidos++; worker.postMessage({ t: "render", gen, frames: BLOQUE });
  }
}
function programar(pcm, ms) {
  pedidos = Math.max(0, pedidos - 1);
  const frames = pcm.length / 2;
  if (!frames) { fin = true; comprobarFin(); return; }
  if (ms > BLOQUE / RATE * 1000 * 0.9) lento++;
  let n = frames;
  const falta = durActual * RATE - generado;
  if (falta <= n) { n = Math.max(1, Math.floor(falta)); fin = true; }
  const buf = ctx.createBuffer(2, n, RATE), L = buf.getChannelData(0), R = buf.getChannelData(1);
  for (let i = 0; i < n; i++) { L[i] = pcm[2 * i] / 32768; R[i] = pcm[2 * i + 1] / 32768; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(salida);
  const at = Math.max(siguienteAt, ctx.currentTime + 0.06);
  src.start(at);
  tramos.push({ at, off: generado / RATE, dur: n / RATE });
  if (tramos.length > 40) tramos.splice(0, tramos.length - 40);
  siguienteAt = at + n / RATE; generado += n;
  fuentes.push(src);
  src.onended = () => { fuentes = fuentes.filter((f) => f !== src); pedir(); comprobarFin(); };
  pedir();
}
function comprobarFin() {
  if (fin && !fuentes.length && pedidos === 0 && reproduciendo) siguiente(true);
}

worker.onmessage = ({ data: m }) => {
  if (m.gen !== gen) return;
  if (m.t === "info") {
    actual.info = m;
    durActual = duracion(actual.p, m.song + 1, m.md5) || DURACION_DEF;
    if (actual.desde) generado = Math.floor(actual.desde * RATE);
    siguienteAt = ctx.currentTime + 0.05;
    pintarReproductor(); medios(); pedir();
  } else if (m.t === "pcm") programar(m.pcm, m.ms);
  else if (m.t === "seeked") { siguienteAt = ctx.currentTime + 0.05; pedir(); }
  else if (m.t === "error") { avisar("No se ha podido reproducir: " + m.msg); reproduciendo = false; pintarReproductor(); }
};

async function bytesDe(p) {
  if (p.startsWith("local:")) return locales.get(p.slice(6));
  const url = HVSC + p.split("/").map(encodeURIComponent).join("/");
  let cache = null; try { cache = await caches.open("sid-temas"); } catch (e) {}
  const c = cache && await cache.match(url);
  if (c) return new Uint8Array(await c.arrayBuffer());
  const r = await fetch(url);
  if (!r.ok) throw new Error("el servidor respondió " + r.status);
  const b = await r.arrayBuffer();
  if (cache) cache.put(url, new Response(b.slice(0)));
  return new Uint8Array(b);
}

async function tocar(p, song, desde) {
  prepararAudio();
  if (ctx.state === "suspended") ctx.resume();
  if (audioEl && audioEl.paused) audioEl.play().catch(() => {});
  pararFuentes(); gen++; fin = false; generado = 0; lento = 0;
  const g = gen;
  actual = { p, song: song || 0, local: p.startsWith("local:"), desde: desde || 0 };
  reproduciendo = true; durActual = DURACION_DEF;
  pintarReproductor(); repintarFilas();
  let bytes;
  try { bytes = await bytesDe(p); } catch (e) {
    if (g !== gen) return;
    reproduciendo = false; pintarReproductor();
    return avisar("No se ha podido descargar el tema (" + (e.message || e) + ").");
  }
  if (g !== gen) return;
  actual.bytes = bytes;
  const songIdx = song ? song - 1 : (() => { const v = new DataView(bytes.buffer, bytes.byteOffset); return Math.max(0, v.getUint16(0x10) - 1); })();
  actual.song = songIdx + 1;
  worker.postMessage({ t: "load", gen, bytes: bytes.slice(0).buffer, song: songIdx, motor: ajustes.motor, modelo: ajustes.modelo, desde: desde || 0 });
}

function reproducirDe(lista, i) {
  cola = lista.slice(); posCola = i;
  const it = cola[i]; tocar(it.p, it.s);
}
function siguiente(auto) {
  if (cola.length && posCola < cola.length - 1) { posCola++; tocar(cola[posCola].p, cola[posCola].s); return; }
  if (auto) { reproduciendo = false; pararFuentes(); pintarReproductor(); repintarFilas(); }
}
function anterior() {
  if (posicion() > 4 || posCola <= 0) return saltar(0);
  posCola--; tocar(cola[posCola].p, cola[posCola].s);
}
function alternar() {
  if (!actual) { if (ultimaLista.length) reproducirDe(ultimaLista, 0); return; }
  if (!reproduciendo) {
    if (fin && !fuentes.length) return tocar(actual.p, actual.song);
    reproduciendo = true; ctx.resume(); if (audioEl) audioEl.play().catch(() => {});
  } else { reproduciendo = false; ctx.suspend(); }
  pintarReproductor(); repintarFilas(); medios();
}
function saltar(s) {
  if (!actual || !actual.info) return;
  s = Math.max(0, Math.min(s, durActual - 1));
  pararFuentes(); gen++; fin = false;
  generado = Math.floor(s * RATE);
  worker.postMessage({ t: "seek", gen, s });
  if (!reproduciendo) { reproduciendo = true; ctx.resume(); }
  pintarReproductor();
}
function cambiarSubtema(n) { if (actual) tocar(actual.p, n); }
function alAzar() {
  if (!paths.length) return;
  const p = paths[Math.floor(Math.random() * paths.length)];
  reproducirDe([{ p }], 0);
}

// ---------- Reproductor y pantalla de bloqueo ----------
function pintarReproductor() {
  const r = $("reproductor");
  r.hidden = !actual;
  if (!actual) return;
  const t = actual.info && actual.info.textos || [];
  $("r-titulo").textContent = t[0] || tituloDe(actual.p);
  $("r-autor").textContent = [t[1] || autorDe(actual.p), t[2]].filter(Boolean).join(" · ");
  $("r-play").textContent = reproduciendo ? "❚❚" : "▶";
  $("r-play").setAttribute("aria-label", reproduciendo ? "Pausa" : "Reproducir");
  const n = actual.info ? actual.info.songs : 1;
  const sel = $("r-sub");
  sel.hidden = n < 2;
  if (n > 1 && sel.options.length !== n) sel.innerHTML = Array.from({ length: n }, (_, i) => `<option value="${i + 1}">Tema ${i + 1} de ${n}</option>`).join("");
  if (n > 1) sel.value = actual.song;
  const fav = favs.some((f) => f.p === actual.p && (f.s || 0) === (n > 1 ? actual.song : 0));
  $("r-fav").textContent = fav ? "★" : "☆"; $("r-fav").classList.toggle("si", fav);
  const mod = actual.info && actual.info.modelos && actual.info.modelos[0];
  $("r-chip").textContent = actual.info ? (ajustes.modelo === "auto" ? (mod && mod !== "UNKNOWN" && mod !== "ANY" ? mod.replace("MOS", "") : "6581") : ajustes.modelo.replace("MOS", "")) + " · " + (ajustes.motor === "residfp" ? "reSIDfp" : "SIDLite") : "Cargando…";
  $("lento").hidden = !(lento > 3 && ajustes.motor === "residfp");
}
function tic() {
  if (actual) {
    const p = posicion();
    $("r-pos").textContent = mmss(p); $("r-dur").textContent = mmss(durActual);
    if (!arrastrando) $("r-barra").value = Math.round(p / durActual * 1000);
  }
  requestAnimationFrame(tic);
}
function medios() {
  if (!("mediaSession" in navigator) || !actual) return;
  const t = actual.info && actual.info.textos || [];
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t[0] || tituloDe(actual.p), artist: t[1] || autorDe(actual.p), album: t[2] || "Commodore 64",
    artwork: [{ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }]
  });
  navigator.mediaSession.playbackState = reproduciendo ? "playing" : "paused";
  try { navigator.mediaSession.setPositionState({ duration: durActual, position: Math.min(posicion(), durActual), playbackRate: 1 }); } catch (e) {}
}
if ("mediaSession" in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => { if (!reproduciendo) alternar(); });
  ms.setActionHandler("pause", () => { if (reproduciendo) alternar(); });
  ms.setActionHandler("nexttrack", () => siguiente());
  ms.setActionHandler("previoustrack", () => anterior());
  try { ms.setActionHandler("seekto", (d) => saltar(d.seekTime)); } catch (e) {}
}
function repintarFilas() { if (vista !== "explorar" || ultimaLista.length) { const y = $("lista").scrollTop; pintar(); $("lista").scrollTop = y; } }
function avisar(txt) { const a = $("aviso"); a.hidden = false; a.textContent = txt; clearTimeout(avisar.t); avisar.t = setTimeout(() => { if (paths.length) a.hidden = true; }, 8000); }

function alternarFav(p, s) {
  s = s || 0;
  const i = favs.findIndex((f) => f.p === p && (f.s || 0) === s);
  if (i >= 0) favs.splice(i, 1); else favs.push(s ? { p, s } : { p });
  guardar("favs", favs); pintarReproductor(); repintarFilas();
}

// ---------- Eventos ----------
let arrastrando = false;
$("vistas").onclick = (e) => { const b = e.target.closest("button[data-v]"); if (!b) return; vista = b.dataset.v; guardar("vista", vista); pintar(); if (vista === "buscar") $("q").focus(); };
let tq; $("q").oninput = () => { clearTimeout(tq); tq = setTimeout(pintar, 120); };
$("ruta").onclick = (e) => { const b = e.target.closest("[data-c]"); if (b) { carpeta = b.dataset.c; pintar(); } };
$("lista").onclick = (e) => {
  if (e.target.closest("[data-abrir]")) return $("archivo").click();
  const d = e.target.closest(".dir"); if (d) { carpeta = d.dataset.c; pintar(); $("lista").scrollTop = 0; return; }
  const f = e.target.closest("[data-fav]"); if (f) { const it = ultimaLista[+f.dataset.fav]; alternarFav(it.p, it.s); return; }
  const t = e.target.closest("[data-i]"); if (!t) return;
  const i = +t.dataset.i, it = ultimaLista[i];
  if (actual && actual.p === it.p && (!it.s || it.s === actual.song)) return alternar();
  reproducirDe(ultimaLista, i);
};
$("r-play").onclick = alternar;
$("r-sig").onclick = () => siguiente();
$("r-ant").onclick = anterior;
$("r-sub").onchange = (e) => cambiarSubtema(+e.target.value);
$("r-fav").onclick = () => { if (actual) alternarFav(actual.p, actual.info && actual.info.songs > 1 ? actual.song : 0); };
$("r-barra").oninput = () => { arrastrando = true; $("r-pos").textContent = mmss($("r-barra").value / 1000 * durActual); };
$("r-barra").onchange = () => { arrastrando = false; saltar($("r-barra").value / 1000 * durActual); };
$("azar").onclick = alAzar;
$("abrir").onclick = () => $("archivo").click();
$("archivo").onchange = async (e) => {
  const fs = [...e.target.files]; if (!fs.length) return;
  for (const f of fs) locales.set(f.name, new Uint8Array(await f.arrayBuffer()));
  vista = "locales"; pintar();
  reproducirDe(ultimaLista, ultimaLista.findIndex((it) => it.p === "local:" + fs[0].name));
  e.target.value = "";
};
$("ajustes").onclick = () => $("panel").showModal();
$("motor").value = ajustes.motor; $("modelo").value = ajustes.modelo;
$("panel").onchange = () => {
  ajustes.motor = $("motor").value; ajustes.modelo = $("modelo").value; guardar("ajustes", ajustes);
  if (actual && actual.info) tocar(actual.p, actual.song, posicion());
};
$("lento").onclick = () => { $("motor").value = "sidlite"; $("panel").onchange(); };
document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, select, textarea")) return;
  if (e.code === "Space") { e.preventDefault(); alternar(); }
});

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
pintar(); tic(); cargarCatalogo();
