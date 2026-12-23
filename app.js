// Reproductor SID: catálogo de la HVSC, búsqueda, listas, radio y reproducción.
import { lista as listaCanciones, todas as todasCanciones, guardarTodas as guardarCanciones, enlaceCancion } from "./tracker/compartir.js";
import { duracion as duracionCancion, migrar } from "./tracker/secuenciador.js";
import { explicar } from "./rayos.js";
const HVSC = "https://www.hvsc.c64.org/download/C64Music";
const CATALOGO = HVSC + "/DOCUMENTS/Songlengths.md5";
const STIL = HVSC + "/DOCUMENTS/STIL.txt";   // quién compuso el original de cada versión
const BLOQUE_S = 0.1, ADELANTO = 3, DURACION_DEF = 180, MAX_RES = 300, RELOJ_PAL = 985248;
let RATE = 44100;                            // pasa a ser la del dispositivo al crear el audio

const $ = (id) => document.getElementById(id);
const leer = (k, d) => { try { const v = JSON.parse(localStorage.getItem("sid:" + k)); return v == null ? d : v; } catch (e) { return d; } };
const guardar = (k, v) => { try { localStorage.setItem("sid:" + k, JSON.stringify(v)); } catch (e) {} };
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const limpio = (o) => JSON.parse(JSON.stringify(o));

// ---------- Ajustes y datos propios ----------
const ajustes = Object.assign({ motor: "residfp", modelo: "auto", ficha: true, subtemas: true, corto: 20, curva: 0.5 }, leer("ajustes", {}));
let favs = leer("favs", []);              // [{p, s}] p = ruta HVSC o "local:nombre"
let listas = leer("listas", []);          // [{id, nombre, items: [{p, s}]}]
let historial = leer("historial", []);    // [{p, s, t}] lo último primero
let marcas = leer("marcas", { favs: 0, listas: 0, historial: 0 });   // cuándo cambió cada cosa (sincronización)
const locales = new Map();                // nombre -> bytes de archivos abiertos del dispositivo
function cambiado(campo) {
  marcas[campo] = Date.now();
  guardar(campo, { favs, listas, historial }[campo]); guardar("marcas", marcas);
  sync.subir();
}

// ---------- Catálogo ----------
let paths = [], lens = [], claves = [], porRuta = new Map(), porMd5 = new Map();
let carpetasMusicos = null;   // carpeta del músico -> {nombre, clave, temas}
function musicos_() {
  if (carpetasMusicos) return carpetasMusicos;
  carpetasMusicos = new Map();
  for (const p of paths) {
    const c = carpetaMusico(p); if (!c) continue;
    if (!carpetasMusicos.has(c)) { const nombre = nombrePersona(c.split("/")[3]); carpetasMusicos.set(c, { nombre, clave: claveNombre(nombre), temas: [] }); }
    carpetasMusicos.get(c).temas.push(p);
  }
  return carpetasMusicos;
}
function nombrePersona(n) {
  const partes = n.split("_");
  return partes.length === 2 ? partes[1] + " " + partes[0] : partes.join(" ");
}
function carpetaMusico(p) { const s = p.split("/"); return s[1] === "MUSICIANS" && s.length > 4 ? "/" + s.slice(1, 4).join("/") + "/" : ""; }
function autorDe(p) {
  if (p.startsWith("local:")) return "Archivo de tu dispositivo";
  if (esMia(p)) { const c = cancionDe(p); return "Tu canción · " + (c ? (c.autor ? c.autor + " · " : "") + MAQ_MIA[c.maquina] : "Componer"); }
  if (esCpc(p) || esGrab(p)) { const e = cpcPor.get(p); return e ? e.musica || e.editora || "Amstrad CPC" : "Amstrad CPC"; }
  const s = p.split("/");
  if (s[1] === "MUSICIANS") return nombrePersona(s[3] || "");
  return ({ GAMES: "Juegos", DEMOS: "Demos" }[s[1]] || s[1]) + (s.length > 3 ? " · " + s.slice(2, -1).join(" / ").replace(/_/g, " ") : "");
}
function tituloDe(p) {
  if (esMia(p)) { const c = cancionDe(p); return c ? c.titulo || "Sin título" : "Canción borrada"; }
  if (esCpc(p) || esGrab(p)) { const e = cpcPor.get(p); return e ? e.titulo : p.slice(4).split("/").pop().replace(/\.(bin|reg\.gz)$/i, ""); }
  return p.split("/").pop().replace(/^local:/, "").replace(/\.sid$/i, "").replace(/_/g, " "); }
function duracion(p, song, md5) {
  if (esMia(p)) { const c = cancionDe(p); return c ? duracionCancion(c) + 1.5 : null; }
  if (esCpc(p)) { const e = cpcPor.get(p), x = e && e.temas[(song || 1) - 1]; return x ? x[1] / 10 : null; }
  let i = porRuta.get(p); if (i == null && md5) i = porMd5.get(md5); if (i == null) return null;
  const t = lens[i].split(" ")[song - 1]; if (!t) return null;
  const m = /^(\d+):(\d+)(?:\.(\d+))?/.exec(t); if (!m) return null;
  return +m[1] * 60 + +m[2] + (m[3] ? +("0." + m[3]) : 0);
}
function subtemas(p) { if (esMia(p)) return 1; if (esCpc(p) || esGrab(p)) { const e = cpcPor.get(p); return e ? e.temas.length : 0; } const i = porRuta.get(p); return i == null ? 0 : lens[i].split(" ").length; }
function esCorto(p, s) { if (!ajustes.corto) return false; const d = duracion(p, s || 1); return d != null && d < ajustes.corto; }

function procesar(txt) {
  const P = [], L = [], M = []; let ruta = null;
  for (const linea of txt.split(/\r?\n/)) {
    if (linea.startsWith("; /")) ruta = linea.slice(2).trim();
    else if (ruta && linea.indexOf("=") === 32) { P.push(ruta); M.push(linea.slice(0, 32)); L.push(linea.slice(33).trim()); ruta = null; }
  }
  paths = P; lens = L; porRuta = new Map(P.map((p, i) => [p, i])); porMd5 = new Map(M.map((m, i) => [m, i]));
  claves = P.map((p) => norm(tituloDe(p) + " " + autorDe(p) + " " + p.replace(/_/g, " ")));
  clavesBase = null; carpetasMusicos = null;
  if (stil.size) unirStil();
}
async function deCache(url, decodificarCon) {
  let cache = null; try { cache = await caches.open("sid-hvsc"); } catch (e) {}
  const guardada = cache && await cache.match(url);
  const reciente = guardada && Date.now() - (+guardada.headers.get("x-guardado") || 0) < 7 * 864e5;
  return { cache, guardada, reciente,
    async bajar() {
      const r = await fetch(url, { cache: "no-cache" });
      if (!r.ok) throw new Error("el servidor respondió " + r.status);
      const txt = decodificarCon ? decodificarCon(await r.arrayBuffer()) : await r.text();
      if (cache) await cache.put(url, new Response(txt, { headers: { "x-guardado": String(Date.now()) } }));
      return txt;
    } };
}
async function cargarCatalogo() {
  const d = await deCache(CATALOGO);
  if (d.guardada) { procesar(await d.guardada.text()); listo(); if (d.reciente) return; }
  else $("estado").textContent = "Descargando el catálogo de la HVSC…";
  try { procesar(await d.bajar()); listo(); }
  catch (e) {
    if (d.guardada) return;
    $("estado").innerHTML = "";
    $("aviso").hidden = false;
    $("aviso").innerHTML = "<b>No se ha podido descargar el catálogo de la HVSC.</b> " +
      "Puede que no haya conexión o que el servidor no deje a otras webs descargar sus archivos (" + esc(e.message || e) + "). " +
      "Mientras tanto puedes abrir archivos .sid de tu dispositivo.";
  }
}
function listo() {
  estadoMaquina();
  $("aviso").hidden = true;
  pintar(); abrirCompartido();
}

// ---------- STIL: temas originales que versiona cada SID ----------
let stil = new Map();          // ruta -> [{s, t, a}]  s = subtema (0 = el único o todos)
let notas = new Map();         // ruta -> {subtema: comentario de la STIL}
let originales = new Map();    // clave del compositor -> {nombre, items: [{p, s, c}]}
function procesarStil(txt) {
  const m = new Map(), n = new Map(); let ruta = null, s = 0, campo = null, ult = null;
  const nota = (txt) => { if (!n.has(ruta)) n.set(ruta, {}); const o = n.get(ruta); o[s] = (o[s] ? o[s] + " " : "") + txt; };
  for (const linea of txt.split(/\r?\n/)) {
    if (linea.startsWith("/")) { ruta = linea.trim().endsWith("/") ? null : linea.trim(); s = 0; campo = null; ult = null; continue; }
    if (!ruta) continue;
    const sub = /^\(#(\d+)\)\s*$/.exec(linea);
    if (sub) { s = +sub[1]; campo = null; ult = null; continue; }
    const f = /^\s*(NAME|AUTHOR|TITLE|ARTIST|COMMENT):\s?(.*)$/.exec(linea);
    if (f) {
      campo = f[1];
      if (campo === "TITLE") { ult = { s, t: f[2].trim(), a: "" }; if (!m.has(ruta)) m.set(ruta, []); m.get(ruta).push(ult); }
      else if (campo === "ARTIST" && ult) ult.a = f[2].trim();
      else if (campo === "ARTIST") { ult = { s, t: "", a: f[2].trim() }; if (!m.has(ruta)) m.set(ruta, []); m.get(ruta).push(ult); }
      else if (campo === "COMMENT") nota(f[2].trim());
      continue;
    }
    if (/^\s+\S/.test(linea) && ult && (campo === "TITLE" || campo === "ARTIST")) {
      if (campo === "TITLE") ult.t += " " + linea.trim(); else ult.a += " " + linea.trim();
    } else if (/^\s+\S/.test(linea) && campo === "COMMENT") nota(linea.trim());
    else if (!linea.trim()) campo = null;
  }
  stil = m; notas = n;
  if (paths.length) unirStil();
}
const claveNombre = (n) => norm(n).replace(/[^a-z0-9]+/g, " ").trim();
let clavesBase = null;
function unirStil() {
  if (!clavesBase || clavesBase.length !== claves.length) clavesBase = claves.slice();
  const o = new Map();
  claves = paths.map((p, i) => {
    const vs = stil.get(p); if (!vs) return clavesBase[i];
    for (const v of vs) {
      if (!v.a) continue;
      for (const nombre of v.a.split(/\s*(?:\/|&|,| and | y | feat\.? )\s*/i)) {
        const k = claveNombre(nombre); if (!k) continue;
        if (!o.has(k)) o.set(k, { nombre: nombre.trim(), items: [] });
        o.get(k).items.push({ p, s: v.s || undefined, c: v });
      }
    }
    return clavesBase[i] + " " + norm(vs.map((v) => v.t + " " + v.a).join(" "));
  });
  originales = o;
  if (vista !== "listas") pintar();
}
function versionDe(p, song) {
  const vs = stil.get(p); if (!vs) return null;
  return vs.find((v) => v.s === song) || vs.find((v) => v.s === 0) || null;
}
function textoVersion(v) {
  if (!v) return "";
  const t = v.t.replace(/\s*\(\d+:\d+.*?\)\s*$/, "");
  // Sin ARTIST, el TITLE de la STIL es solo el nombre del tema, no una versión.
  if (!v.a) return t ? "«" + t + "»" : "";
  return "Versión de " + v.a + (t ? ": «" + t + "»" : "");
}
// La STIL no siempre viene en UTF-8: si no lo es, se lee como Latin-1.
function decodificar(buf) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
  catch (e) { return new TextDecoder("windows-1252").decode(buf); }
}
async function cargarStil() {
  const d = await deCache(STIL, decodificar);
  if (d.guardada) { procesarStil(await d.guardada.text()); if (d.reciente) return; }
  try { procesarStil(await d.bajar()); } catch (e) {}
}

// ---------- Cabeceras: título, autor y «released» (año y editora) de cada SID ----------
// cabeceras.json (creado cada mes por GitHub Actions) las trae todas; si no está,
// se leen de cada archivo al descargarlo.
const cabeceras = new Map();
let indice = false;
const latin = new TextDecoder("windows-1252");
function cadena(b, o) { let s = latin.decode(b.subarray(o, o + 32)); const k = s.indexOf("\0"); return (k < 0 ? s : s.slice(0, k)).trim(); }
function leerCabecera(b) {
  if (!b || b.length < 0x76) return null;
  return { titulo: cadena(b, 0x16), autor: cadena(b, 0x36), publicado: cadena(b, 0x56) };
}
async function cargarIndice() {
  try {
    const r = await fetch("cabeceras.json"); if (!r.ok) return;
    const j = await r.json();
    for (const dir in j.d) for (const f in j.d[dir]) {
      const p = dir + f, v = j.d[dir][f];
      if (!cabeceras.has(p) || !cabeceras.get(p).publicado) cabeceras.set(p, { publicado: v[0], titulo: v[1] || "" });
    }
    indice = true; anyos = null; editoras = null;
    if (vista === "explorar" || vista === "buscar") repintarFilas();
  } catch (e) {}
}
function anyoDe(p) {
  const c = cabeceras.get(p); if (!c || !c.publicado) return 0;
  const m = /^((?:19|20)\d)(\d|\?)/.exec(c.publicado); if (!m) return 0;
  return +(m[1] + (m[2] === "?" ? "5" : m[2]));   // «198?» cuenta como mitad de década
}
function pubDe(p) { const c = cabeceras.get(p); return c && c.publicado && !/^<\?>$/.test(c.publicado) ? c.publicado : ""; }
function editoraDe(p) { return pubDe(p).replace(/^\s*(?:19|20)[\d?]{2}(?:-\d{2,4})?\s*/, "").trim(); }
const REMIX = /(^|[^a-z])(re-?mix|rmx|remake|cover|tribute|medley|arrangement|bootleg|mash-?up)([^a-z]|$)/i;
function tipoDe(p) {
  if (REMIX.test(tituloDe(p)) || REMIX.test((cabeceras.get(p) || {}).titulo || "")) return "remix";
  const vs = stil.get(p);
  if (vs && vs.some((v) => v.a && v.s === 0) || (vs && subtemas(p) <= 1 && vs.some((v) => v.a))) return "version";
  return "original";
}
let pendientes = new Set(), activos = 0, repintarT = null;
function pedirCabeceras(items) {
  for (const it of items) if (!it.p.startsWith("local:") && !esMia(it.p) && !(cabeceras.get(it.p) || {}).publicado && !cabeceras.has(it.p)) pendientes.add(it.p);
  while (activos < 6 && pendientes.size) {
    const p = pendientes.values().next().value; pendientes.delete(p); activos++;
    bytesDe(p).then((b) => { cabeceras.set(p, leerCabecera(b) || {}); }, () => { cabeceras.set(p, {}); })
      .finally(() => {
        activos--; pedirCabeceras([]);
        clearTimeout(repintarT); repintarT = setTimeout(() => { if (!activos) repintarFilas(); }, 150);
      });
  }
}
async function cabeceraDe(p) {
  if ((cabeceras.get(p) || {}).publicado != null && cabeceras.has(p)) return cabeceras.get(p);
  try { const c = leerCabecera(await bytesDe(p)) || {}; cabeceras.set(p, c); return c; } catch (e) { return {}; }
}

// ---------- Ficha del juego: carátula, año y compañía ----------
// Los datos del propio SID siempre; carátula de libretro-thumbnails y datos de
// Wikipedia y Wikidata solo si la ficha está activada.
const WP = "https://en.wikipedia.org/w/api.php", WD = "https://www.wikidata.org/w/api.php";
let fichas = leer("fichas2", {}), fichaDe = null, fichaPedida = null;
try { localStorage.removeItem("sid:fichas"); } catch (e) {}
const LIBRETRO = "https://raw.githubusercontent.com/libretro-thumbnails/Commodore_-_64/master/";
let portadas = null, portadasP = null;
function cargarPortadas() {
  if (!portadasP) portadasP = fetch("portadas.json").then((r) => r.json()).then((j) => { portadas = j.juegos; pintarFicha(); if (vista === "explorar") repintarFilas(); }).catch(() => { portadasP = null; });
  return portadasP;
}
const sinParentesis = (s) => s.replace(/\s*\([^)]*\)\s*/g, " ").trim();
const ROMANOS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6" };
const claveJuego = (s) => norm(s).replace(/&/g, " and ").trim().replace(/^the\s+|,\s*the$/g, "").replace(/[^a-z0-9]+/g, " ").trim()
  .split(" ").map((w) => ROMANOS[w] || w).join(" ");
function tituloJuego(p, cab) {
  let t = (cab && cab.titulo) || tituloDe(p);
  t = t.replace(/\s*[-–:]\s*(title|intro|ingame|in-game|highscore|hi-score|game over|loader|end|music|tune|theme|level).*$/i, "");
  return sinParentesis(t.replace(/\s+(part|pt\.?)\s*\d+$/i, "")).trim();
}
function portadaDe(p, cab) {
  if (!portadas) { cargarPortadas(); return null; }
  const cands = [tituloJuego(p, cab), tituloDe(p), cab && cab.titulo || ""];
  for (const c of cands.slice()) { const k = c.split(/\s+[-–:]\s+/)[0]; if (k !== c) cands.push(k); }
  for (const c of cands) {
    const e = portadas[claveJuego(c)];
    if (e && (e[0] || e[1])) return {
      caja: e[0] ? LIBRETRO + "Named_Boxarts/" + encodeURIComponent(e[0]) + ".png" : "",
      titulo: e[1] ? LIBRETRO + "Named_Titles/" + encodeURIComponent(e[1]) + ".png" : "",
      nombre: (e[0] || e[1]).replace(/\s*\(.*$/, "").replace(/^(.*), The$/, "The $1")
    };
  }
  return null;
}
async function api(url, params) {
  const q = new URLSearchParams(Object.assign({ format: "json", origin: "*", formatversion: "2" }, params));
  const r = await fetch(url + "?" + q); if (!r.ok) throw new Error(r.status); return r.json();
}
async function buscarJuego(titulo, anyo) {
  const k = claveJuego(titulo); if (!k) return null;
  const j = await api(WP, { action: "query", generator: "search", gsrsearch: titulo + " video game", gsrlimit: "10", gsrnamespace: "0",
    prop: "description|pageprops", ppprop: "wikibase_item", redirects: "1" });
  const pags = (j.query && j.query.pages || []).filter((pg) => /video ?game|videojuego/i.test(pg.description || ""));
  let mejor = null, nota = -1;
  for (const pg of pags) {
    const kb = claveJuego(sinParentesis(pg.title));
    let n = kb === k ? 10 : (kb.startsWith(k + " ") || k.startsWith(kb + " ")) ? 4 : -1;
    if (n < 0) continue;
    const a = +(/\b(19[789]\d|20\d\d)\b/.exec(pg.description || "") || [])[1];
    if (anyo && a) n += Math.abs(a - anyo) <= 1 ? 3 : -3;
    n -= (pg.index || 0) * 0.1;
    if (n > nota) { nota = n; mejor = pg; }
  }
  if (!mejor) return null;
  const f = { titulo: mejor.title, url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(mejor.title.replace(/ /g, "_")), desc: mejor.description || "" };
  const q = mejor.pageprops && mejor.pageprops.wikibase_item;
  if (q) try {
    const e = (await api(WD, { action: "wbgetentities", ids: q, props: "claims|descriptions", languages: "es" })).entities[q];
    const ids = (p) => ((e.claims || {})[p] || []).map((c) => c.mainsnak.datavalue && c.mainsnak.datavalue.value.id).filter(Boolean);
    const fechas = ((e.claims || {}).P577 || []).map((c) => c.mainsnak.datavalue && c.mainsnak.datavalue.value.time).filter(Boolean).sort();
    if (fechas[0]) f.anyo = fechas[0].slice(1, 5);
    if (e.descriptions && e.descriptions.es) f.desc = e.descriptions.es.value;
    const ed = ids("P123").slice(0, 3), de = ids("P178").slice(0, 3), todos = [...new Set(ed.concat(de))];
    if (todos.length) {
      const L = (await api(WD, { action: "wbgetentities", ids: todos.join("|"), props: "labels", languages: "es|en" })).entities;
      const nombre = (id) => { const l = L[id] && L[id].labels; return l && (l.es || l.en) ? (l.es || l.en).value : ""; };
      f.editora = ed.map(nombre).filter(Boolean).join(", ");
      f.desarrollo = de.map(nombre).filter(Boolean).join(", ");
    }
  } catch (err) {}
  return f;
}
async function pedirFicha(p, cab) {
  const titulo = tituloJuego(p, cab), anyo = anyoDe(p), k = claveJuego(titulo) + "|" + (anyo || "");
  if (fichaPedida === k) return; fichaPedida = k;
  const g = fichas[k];
  if (g && Date.now() - g.t < 60 * 864e5) { fichaDe = { p, f: g.f }; return pintarFicha(); }
  fichaDe = { p, cargando: true }; pintarFicha();
  let f = null; try { f = await buscarJuego(titulo, anyo); } catch (e) { fichaPedida = null; fichaDe = { p, error: true }; return pintarFicha(); }
  fichas[k] = { t: Date.now(), f };
  const ks = Object.keys(fichas); if (ks.length > 600) ks.sort((a, b) => fichas[a].t - fichas[b].t).slice(0, 100).forEach((x) => delete fichas[x]);
  guardar("fichas2", fichas);
  if (actual && actual.p === p) { fichaDe = { p, f }; pintarFicha(); }
}
// Enlaces externos de un tema: remixes modernos, DeepSID y CSDb.
function enlacesTema(p, titulo) {
  if (p.startsWith("local:")) return "";
  const r = p.slice(1);
  return `<p class="fuente">
    <a href="https://www.slayradio.org/sid_info.php?sid_tune=${encodeURI(r)}" target="_blank" rel="noopener">Remixes en SLAY Radio ↗</a> ·
    <a href="https://deepsid.chordian.net/?file=${encodeURI(p)}" target="_blank" rel="noopener">DeepSID ↗</a> ·
    <a href="https://csdb.dk/search/?seinsel=all&search=${encodeURIComponent(titulo)}" target="_blank" rel="noopener">CSDb ↗</a></p>`;
}
function pintarFicha() {
  const ancho = matchMedia("(min-width: 1000px)").matches;
  const hay = !!actual && ajustes.ficha;
  document.body.classList.toggle("con-ficha", hay && ancho);
  $("ficha").hidden = !(hay && ancho);
  $("r-portada").hidden = true;
  if (!hay) return;
  if (esMia(actual.p)) { document.body.classList.remove("con-ficha"); $("ficha").hidden = true; return; }
  if (esCpc(actual.p)) return pintarFichaCpc(ancho);
  const p = actual.p, cab = cabeceras.get(p) || leerCabecera(actual.bytes) || {}, t = actual.info && actual.info.textos || [];
  const demo = p.startsWith("/DEMOS/");
  if (!demo && actual.bytes && (!fichaDe || fichaDe.p !== p)) pedirFicha(p, cab);
  const fd = fichaDe && fichaDe.p === p ? fichaDe : {}, f = fd.f;
  const po = demo ? null : portadaDe(p, cab);
  const img = po ? (po.caja || po.titulo) : "";
  const pie = po ? (po.caja ? "Carátula de la versión de C64" : "Pantalla de título en el C64") : "";
  const pub = t[2] || cab.publicado || "";
  const v = actual.local ? null : versionDe(p, actual.song);
  const nt = notas.get(p), com = nt ? [nt[0], nt[actual.song]].filter(Boolean).join(" ") : "";
  const fila = (k, val) => val ? `<dt>${k}</dt><dd>${esc(val)}</dd>` : "";
  const cm = carpetaMusico(p);
  const titulo = f ? sinParentesis(f.titulo) : po ? po.nombre : tituloJuego(p, cab);
  const html = `
    ${img ? `<figure class="portada"><img src="${esc(img)}" alt="${esc(pie)}" data-otra="${esc(po.caja && po.titulo ? po.titulo : "")}" onerror="if(this.dataset.otra){this.src=this.dataset.otra;this.dataset.otra='';this.nextElementSibling.textContent='Pantalla de título en el C64'}else{this.parentNode.classList.add('vacia');this.remove()}"><figcaption>${esc(pie)}</figcaption></figure>` : `<div class="portada vacia">▚</div>`}
    ${po && po.caja && po.titulo ? `<img class="pantalla" src="${esc(po.titulo)}" alt="Pantalla de título en el C64" onerror="this.remove()">` : ""}
    <h3>${esc(titulo)}</h3>
    ${f && f.desc ? `<p class="desc">${esc(f.desc)}</p>` : ""}
    <dl>
      ${fila("Año", f && f.anyo || (anyoDe(p) ? String(anyoDe(p)) : ""))}
      ${fila("Editora", f && f.editora)}
      ${fila("Desarrollo", f && f.desarrollo)}
      ${fila("En el SID", pub)}
      ${cm ? `<dt>Música</dt><dd><a href="#" data-musico="${esc(cm)}">${esc(t[1] || cab.autor || autorDe(p))}</a></dd>` : fila("Música", t[1] || cab.autor || autorDe(p))}
      ${fila("Versión de", v && v.a ? v.a + (v.t ? ": «" + v.t.replace(/\s*\(\d+:\d+.*?\)\s*$/, "") + "»" : "") : "")}
    </dl>
    ${com ? `<p class="nota">${esc(com)}</p>` : ""}
    <p class="fuente">${f ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">Ver en Wikipedia ↗</a>` : demo ? "Tema de una demo." : fd.error ? "No se ha podido consultar Wikipedia." : fd.cargando ? "Buscando el año y la compañía…" : po ? "" : "No he encontrado este juego."}</p>
    ${enlacesTema(p, titulo)}`;
  mostrarFicha(html, img, ancho);
}
// En pantalla ancha, al lado; en el móvil, la carátula pequeña abre la ficha en una ventana.
function mostrarFicha(html, img, ancho) {
  if (ancho) document.body.style.setProperty("--alto-rep", $("reproductor").offsetHeight + "px");
  if (ancho) { if ($("ficha").dataset.html !== html) { $("ficha").innerHTML = html; $("ficha").dataset.html = html; } }
  else {
    if (img) { $("r-portada").hidden = false; if ($("r-portada").src !== img) $("r-portada").src = img; }
    if ($("dlg-ficha").open && !$("dlg-cuerpo").dataset.grab && $("dlg-cuerpo").dataset.html !== html) { $("dlg-cuerpo").innerHTML = html; $("dlg-cuerpo").dataset.html = html; }
    $("dlg-cuerpo").dataset.pendiente = html;
  }
}
matchMedia("(min-width: 1000px)").addEventListener("change", () => pintarFicha());

// ---------- Ficha del músico ----------
let musicos = leer("musicos", {});
async function bioMusico(nombre) {
  const g = musicos[nombre];
  if (g && Date.now() - g.t < 60 * 864e5) return g.b;
  let b = null;
  for (const [lang, patron] of [["es", /compositor|m[uú]sico|commodore|videojuego|chiptune/i], ["en", /composer|musician|commodore|video game|chiptune/i]]) {
    try {
      const j = await api(`https://${lang}.wikipedia.org/w/api.php`, { action: "query", prop: "extracts|description", exintro: "1", explaintext: "1", exsentences: "4", titles: nombre, redirects: "1" });
      const pg = j.query && j.query.pages && j.query.pages[0];
      if (pg && !pg.missing && pg.extract && patron.test((pg.description || "") + " " + pg.extract)) {
        b = { texto: pg.extract, url: `https://${lang}.wikipedia.org/wiki/` + encodeURIComponent(pg.title.replace(/ /g, "_")), lang }; break;
      }
    } catch (e) { return null; }
  }
  musicos[nombre] = { t: Date.now(), b };
  const ks = Object.keys(musicos); if (ks.length > 300) ks.sort((a, c) => musicos[a].t - musicos[c].t).slice(0, 50).forEach((x) => delete musicos[x]);
  guardar("musicos", musicos);
  return b;
}
function pintarMusico(dir, temas) {
  const nombre = nombrePersona(dir.split("/")[3]);
  const anyosM = temas.map((t) => anyoDe(t.p)).filter(Boolean).sort((a, b) => a - b);
  const eds = new Map(); temas.forEach((t) => { const e = editoraDe(t.p); if (e && !/^<\?>$/.test(e)) eds.set(e, (eds.get(e) || 0) + 1); });
  const topEds = [...eds].sort((a, b) => b[1] - a[1]).slice(0, 4).map((e) => e[0]);
  const juegos = ajustes.ficha && portadas ? temas.map((t) => ({ t, po: portadaDe(t.p, cabeceras.get(t.p)) })).filter((x) => x.po && x.po.caja)
    .sort((a, b) => (anyoDe(a.t.p) || 9999) - (anyoDe(b.t.p) || 9999)).slice(0, 14) : [];
  const slug = norm(nombre).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const g = musicos[nombre];
  $("cabecera").innerHTML = `<div class="cab">
    <h2>${esc(nombre)}</h2>
    <p>${temas.length.toLocaleString("es-ES")} ${temas.length === 1 ? "tema" : "temas"} en la HVSC${anyosM.length ? " · " + anyosM[0] + (anyosM[anyosM.length - 1] !== anyosM[0] ? "–" + anyosM[anyosM.length - 1] : "") : ""}${topEds.length ? " · " + esc(topEds.join(", ")) : ""}</p>
    ${ajustes.ficha ? `<p class="bio" id="bio">${g && g.b ? esc(g.b.texto) + ` <a href="${esc(g.b.url)}" target="_blank" rel="noopener">Wikipedia ↗</a>` : g ? "" : "Buscando su biografía…"}</p>` : ""}
    ${juegos.length ? `<div class="juegos">${juegos.map((x) => `<button data-p="${esc(x.t.p)}" title="${esc(tituloDe(x.t.p))}"><img src="${esc(x.po.caja)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.remove()">${esc(tituloDe(x.t.p))}</button>`).join("")}</div>` : ""}
    <div class="acciones">
      <button class="mini" data-accion="tocar-todo">▶ Escuchar todo</button>
      <button class="mini" data-accion="guardar-todo">⤓ Guardar para escuchar sin conexión</button>
      <a class="mini" href="https://www.remix64.com/composer/${esc(slug)}/" target="_blank" rel="noopener">Remixes en Remix64 ↗</a>
      <a class="mini" href="https://csdb.dk/search/?seinsel=all&search=${encodeURIComponent(nombre)}" target="_blank" rel="noopener">CSDb ↗</a>
    </div></div>`;
  if (ajustes.ficha && !g) bioMusico(nombre).then((b) => {
    const el = $("bio"); if (!el) return;
    el.innerHTML = b ? esc(b.texto) + ` <a href="${esc(b.url)}" target="_blank" rel="noopener">Wikipedia ↗</a>` : "";
  });
  if (ajustes.ficha && !portadas) cargarPortadas();
}

// ---------- Amstrad CPC ----------
// Músicas de CPCMix (se tocan en directo desde su repositorio de GitHub), YM de
// Genesis8bit que CPCMix no tiene (cpc/ym) y, para el resto de juegos, enlaces a las
// grabaciones MP3 de KHInsider. Rutas: «cpc:<id>» (emulado) y «khi:<n>» (grabación).
// Los datos de cada juego se guardan en «cabeceras», como los de los SID, para que
// año, editora, radio y listas funcionen igual en las dos máquinas.
let maquina = leer("maquina", "c64") === "cpc" ? "cpc" : "c64", carpetaCpc = "cpc/";
let cpcCat = null, cpcP = null, portadasCpc = null, portadasCpcP = null;
const cpcPor = new Map();
const esCpc = (p) => String(p).startsWith("cpc:"), esGrab = (p) => String(p).startsWith("khi:");
// Tus canciones de Componer (pestaña ♫): rutas «mis:<id>», guardadas en el navegador por Componer.
const esMia = (p) => String(p).startsWith("mis:");
const MAQ_MIA = { sid: "Commodore 64", ay: "Amstrad CPC / ZX Spectrum", gb: "Game Boy" };
let miasCache = null;
function mias() { if (!miasCache) miasCache = todasCanciones(); return miasCache; }
function cancionDe(p) { const c = mias()[String(p).slice(4)]; return c && !c.borrada ? migrar(c) : null; }
function miasLista() { return listaCanciones().map((c) => ({ p: "mis:" + c.id })); }
addEventListener("storage", (e) => {
  if (e.key !== "componer:canciones") return;
  miasCache = null;
  if ((vista === "listas" && (listaAbierta === "mias" || !listaAbierta)) || vista === "buscar") repintarFilas();
});
const LIBRETRO_CPC = "https://raw.githubusercontent.com/libretro-thumbnails/Amstrad_-_CPC/master/";
// La misma clave que tools/indice-cpc.py: sin acentos, signos ni artículos.
const claveCpc = (s) => norm(String(s || "").replace(/&/g, " and ").replace(/'/g, "")).replace(/[^a-z0-9]+/g, " ").trim()
  .replace(/^(the|la|el|los|las|le|les|l) |\s(the|la|el|los|las|le|les|l)$/g, "").trim().split(" ").map((w) => ROMANOS[w] || w).join(" ");
const esDemoCpc = (e) => /starkos|module|st-128|soundtrakker|fanzine|megademo|\bdemo|\bintro\b|music ?dis[ck]|\bmag\b/i.test(e.titulo + " " + e.extra) || +e.anyo >= 1996;
function cargarCpc() {
  if (!cpcP) cpcP = fetch("cpc/catalogo.json").then((r) => { if (!r.ok) throw new Error("el servidor respondió " + r.status); return r.json(); }).then((j) => {
    const emu = j.emulados.map(([id, titulo, anyo, editora, musica, extra, temas, khi, sub]) => ({ p: "cpc:" + id, id, titulo, anyo, editora, musica, extra, temas, khi, sub }));
    const grab = j.grabaciones.map(([titulo, anyo, editora, musica, extra, khi], i) => ({ p: "khi:" + i, titulo, anyo, editora, musica, extra, khi, temas: [], sub: "" }));
    for (const e of emu.concat(grab)) {
      e.clave = norm([e.titulo, e.sub, e.editora, e.musica, e.anyo, e.extra].join(" "));
      cpcPor.set(e.p, e);
      cabeceras.set(e.p, { titulo: e.titulo, autor: e.musica, publicado: [e.anyo, e.editora].filter(Boolean).join(" ") });
    }
    cpcCat = { emu, grab, pistas: j.pistas, base: j.cpcmix, khi: j.khinsider, temas: emu.reduce((n, e) => n + e.temas.length, 0) };
    estadoMaquina();
    if (maquina === "cpc") pintar();
    if (actual && esCpc(actual.p)) pintarReproductor();
    abrirCompartido();
  }).catch((e) => { cpcP = null; if (maquina === "cpc") { $("estado").textContent = ""; avisar("No se ha podido cargar el catálogo del Amstrad (" + (e.message || e) + ")."); } });
  return cpcP;
}
function portadaCpc(e) {
  if (!portadasCpc) {
    if (!portadasCpcP) portadasCpcP = fetch("cpc/portadas.json").then((r) => r.json()).then((j) => { portadasCpc = j.juegos; pintarFicha(); }).catch(() => { portadasCpcP = null; });
    return null;
  }
  const t = e.titulo || "";
  for (const c of [t, t.split(" - ")[0], t.replace(/\s+(part|parte)\s*\d+$/i, "")]) {
    const x = portadasCpc[claveCpc(c).replace(/ /g, "")];
    if (x && (x[0] || x[1] || x[2])) return {
      caja: x[0] ? LIBRETRO_CPC + "Named_Boxarts/" + encodeURIComponent(x[0]) + ".png" : "",
      titulo: x[1] ? LIBRETRO_CPC + "Named_Titles/" + encodeURIComponent(x[1]) + ".png" : "",
      captura: x[2] ? LIBRETRO_CPC + "Named_Snaps/" + encodeURIComponent(x[2]) + ".png" : ""
    };
  }
  return null;
}
function htmlFichaCpc(e, f, fd) {
  const po = portadaCpc(e), img = po ? (po.caja || po.titulo || po.captura) : "";
  const pie = po ? (po.caja ? "Carátula de la versión de Amstrad CPC" : po.titulo ? "Pantalla de título en el Amstrad CPC" : "Captura del juego en el Amstrad CPC") : "";
  const segunda = po && po.caja ? po.titulo || po.captura : "";
  const dato = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "";
  const grab = esGrab(e.p), pistas = (e.khi || []).map((i) => cpcCat.pistas[i]);
  const parte = (x) => x ? "parte " + x.replace("-", " de ") : "";
  return `
    ${img ? `<figure class="portada"><img src="${esc(img)}" alt="${esc(pie)}" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('vacia');this.remove()"><figcaption>${esc(pie)}</figcaption></figure>` : grab ? "" : `<div class="portada vacia">▚</div>`}
    ${segunda ? `<img class="pantalla" src="${esc(segunda)}" alt="Pantalla del juego en el Amstrad CPC" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
    <h3>${esc(f ? sinParentesis(f.titulo) : e.titulo)}</h3>
    ${e.sub ? `<p class="desc">${esc(e.sub)}</p>` : ""}
    ${f && f.desc ? `<p class="desc">${esc(f.desc)}</p>` : ""}
    <dl>
      ${dato("Año", e.anyo || (f && f.anyo))}
      ${dato("Editora", e.editora || (f && f.editora))}
      ${dato("Desarrollo", f && f.desarrollo)}
      ${e.musica ? `<dt>Música</dt><dd><a href="#" data-cpc-musico="${esc(e.musica)}">${esc(e.musica)}</a></dd>` : ""}
      ${dato("Etiqueta", e.extra)}
      ${dato("Temas", e.temas.length > 1 ? String(e.temas.length) : "")}
    </dl>
    ${grab ? `<p class="nota">Este juego no está en la colección emulada. Puedes escuchar su grabación en MP3 en KHInsider: se abre en su web, fuera de la app.</p>` : ""}
    ${pistas.length ? `<ul class="pistas">${pistas.map(([u, d, x]) => `<li><a href="${esc(cpcCat.khi + u)}" target="_blank" rel="noopener">${grab ? "Escuchar" : "Grabación MP3"}${x ? " · " + parte(x) : ""} · ${esc(d)} ↗</a></li>`).join("")}</ul>` : ""}
    <p class="fuente">${f ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">Ver en Wikipedia ↗</a>` : fd.cargando ? "Buscando el juego en Wikipedia…" : fd.error ? "No se ha podido consultar Wikipedia." : ""}</p>
    <p class="fuente">${grab ? "Grabaciones del álbum «The Complete Amstrad Tunes» de KHInsider." : e.id.startsWith("ym/") ? "Música emulada a partir de la colección YM de CPCMuseum (Genesis8bit)." : `Música emulada del programa original, recopilado en <a href="https://github.com/cpcepower/CPCMix" target="_blank" rel="noopener">CPCMix, de Megachur ↗</a>`}</p>`;
}
// Ficha de un juego que solo está en grabación: se abre en una ventana dentro de la app.
async function abrirGrabacion(e) {
  if (!e) return;
  const c = $("dlg-cuerpo");
  const poner = (f, fd) => { c.innerHTML = htmlFichaCpc(e, f, fd || {}); c.dataset.html = c.innerHTML; c.dataset.grab = e.p; };
  const k = claveJuego(e.titulo) + "|" + (e.anyo || ""), g = fichas[k];
  poner(g && g.f, g || esDemoCpc(e) ? {} : { cargando: true });
  if (!$("dlg-ficha").open) $("dlg-ficha").showModal();
  if (g || esDemoCpc(e) || !ajustes.ficha) return;
  let f = null;
  try { f = await buscarJuego(e.titulo, +e.anyo || 0); fichas[k] = { t: Date.now(), f }; guardar("fichas2", fichas); }
  catch (err) { if ($("dlg-ficha").open && c.dataset.grab === e.p) poner(null, { error: true }); return; }
  if ($("dlg-ficha").open && c.dataset.grab === e.p) poner(f, {});
}
function filaGrab(it, i) {
  const e = cpcPor.get(it.p) || { titulo: "", khi: [] }, n = (e.khi || []).length;
  return `<li class="tema grab" data-i="${i}"><span class="mp3" aria-hidden="true">MP3</span>
    <div class="txt" data-grab="${i}"><b>${esc(e.titulo)}</b><small>${esc([e.anyo, e.editora, e.musica].filter(Boolean).join(" · "))}${n > 1 ? " · " + n + " grabaciones" : ""}</small></div>
    <button class="grabacion" data-grab="${i}" title="Grabación MP3 en KHInsider: se abre en su web">Grabación ↗</button></li>`;
}
function estadoMaquina() {
  const cpc = maquina === "cpc";
  document.body.classList.toggle("cpc", cpc);
  $("titulo-maquina").textContent = enComponer() ? "♫" : cpc ? "CPC" : "SID";
  const pest = enComponer() ? "componer" : maquina;
  document.querySelectorAll("#pestanas button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.p === pest)));
  $("azar").title = cpc ? "Un tema al azar del Amstrad" : "Un tema al azar de toda la colección";
  document.querySelector('#modos button[data-m="original"]').textContent = cpc ? "Solo emulados" : "Versiones";
  $("q").placeholder = cpc ? "Busca en el Amstrad…" : "Busca…";
  $("guia").href = enComponer() ? "guia-componer.html" : cpc ? "ayuda.html#amstrad" : "ayuda.html";
  $("radio-musico").placeholder = cpc ? "Por ejemplo: Whittaker, Brooke" : "Por ejemplo: Hubbard, Galway";
  // En el móvil se ve solo el número; el resto, en pantallas anchas (y en el «?»).
  const recuento = (n, de) => n.toLocaleString("es-ES") + ` temas<span class="largo"> ${de}</span>`;
  if (cpc) $("estado").innerHTML = cpcCat ? recuento(cpcCat.temas, "del Amstrad") : "Cargando…";
  else $("estado").innerHTML = paths.length ? recuento(paths.length, "de la HVSC") : "Cargando…";
}
// «?» junto al recuento: de dónde sale la música de cada máquina, con enlace a cada fuente.
const enlace = (url, txt) => `<a href="${url}" target="_blank" rel="noopener">${txt} ↗</a>`;
function pintarFuentes() {
  const cpc = maquina === "cpc";
  $("fuentes-cuerpo").innerHTML = cpc ? `
    <h2>De dónde sale la música del Amstrad</h2>
    <dl>
      <dt>Música emulada: CPCMix</dt><dd>La mayoría de los temas son los programas de música originales de cada juego o demo, extraídos uno a uno por Megachur desde 2006 en ${enlace("https://github.com/cpcepower/CPCMix", "CPCMix")}. Cada tema se descarga de ese repositorio al escucharlo.</dd>
      <dt>Música emulada: colección YM de CPCMuseum</dt><dd>Unos 170 juegos que no están en CPCMix salen de los archivos YM de CPCMuseum (cpcmuseu.zip y cpctune.zip) que reúne ${enlace("https://www.genesis8bit.fr/frontend/music.php", "Genesis8bit")}.</dd>
      <dt>Grabaciones MP3: KHInsider</dt><dd>Los juegos sin versión emulada enlazan a su grabación en el álbum ${enlace("https://downloads.khinsider.com/game-soundtracks/album/the-complete-amstrad-tunes-gamerip-1984-to-1994", "«The Complete Amstrad Tunes» de KHInsider")}, que se escucha en su web.</dd>
      <dt>Cómo suena</dt><dd>El procesador del Amstrad lo imita ${enlace("https://github.com/superzazu/z80", "z80 de superzazu")} y el chip de sonido AY-3-8912, ${enlace("https://github.com/true-grue/ayumi", "ayumi de Peter Sovietov")}.</dd>
      <dt>Carátulas y fichas</dt><dd>Carátulas, pantallas y capturas de ${enlace("https://github.com/libretro-thumbnails/Amstrad_-_CPC", "libretro-thumbnails")}; año, editora y descripción de ${enlace("https://www.wikipedia.org/", "Wikipedia")} y ${enlace("https://www.wikidata.org/", "Wikidata")}.</dd>
    </dl>
    <p><a href="ayuda.html#fuentes">Más en la guía</a></p>` : `
    <h2>De dónde sale la música del Commodore 64</h2>
    <dl>
      <dt>Música: High Voltage SID Collection</dt><dd>Los más de 61.000 temas son los de la ${enlace("https://www.hvsc.c64.org/", "High Voltage SID Collection (HVSC)")}, el archivo que mantienen voluntarios desde los años noventa. Cada tema se descarga de su web al escucharlo.</dd>
      <dt>Duraciones y versiones</dt><dd>La duración de cada tema sale de la lista Songlengths de la HVSC, y qué temas versionan canciones de otros autores, de su lista STIL.</dd>
      <dt>Año y editora</dt><dd>De los datos que trae cada archivo SID.</dd>
      <dt>Cómo suena</dt><dd>El Commodore 64 y su chip SID los imita ${enlace("https://github.com/libsidplayfp/libsidplayfp", "libsidplayfp")}, preparado para el navegador por ${enlace("https://github.com/chrisgleissner/libsidplayfp-wasm", "libsidplayfp-wasm")}.</dd>
      <dt>Carátulas y fichas</dt><dd>Carátulas y pantallas de título de ${enlace("https://github.com/libretro-thumbnails/Commodore_-_64", "libretro-thumbnails")}; año, editora y descripción de ${enlace("https://www.wikipedia.org/", "Wikipedia")} y ${enlace("https://www.wikidata.org/", "Wikidata")}.</dd>
    </dl>
    <p><a href="ayuda.html#fuentes">Más en la guía</a></p>`;
}
function cambiarMaquina(m) {
  if (m === maquina) return;
  maquina = m; guardar("maquina", m); compartido = null;
  if (m === "cpc") { cargarCpc(); portadaCpc({ titulo: "" }); }
  estadoMaquina(); pintar(); $("rollo").scrollTop = 0;
}
function pintarBusquedaCpc() {
  const q = norm($("q").value.trim());
  if (!cpcCat) return pintarLista([], "Cargando el catálogo del Amstrad…");
  if (compartido && !q) return pintarLista([compartido], "", [{ at: 0, texto: "Te han pasado este tema · pulsa ▶ para escucharlo" }]);
  if (q.length < 2) return pintarLista([], "Escribe un juego, un músico o una editora. Por ejemplo: <i>Gryzor</i>, <i>Whittaker</i>, <i>Ocean</i> o <i>Dinamic</i>.");
  const pal = q.split(/\s+/), vale = (e) => pal.every((w) => e.clave.includes(w));
  const porAnyo = (a, b) => (+a.anyo || 9999) - (+b.anyo || 9999) || a.titulo.localeCompare(b.titulo);
  // Primero, los temas de los músicos cuyo nombre coincide; luego el resto de emulados y las grabaciones.
  const musicos = new Map();
  for (const e of cpcCat.emu) {
    if (!e.musica) continue;
    const k = norm(e.musica);
    if (pal.every((w) => w.length >= 3 && k.includes(w))) { if (!musicos.has(e.musica)) musicos.set(e.musica, []); musicos.get(e.musica).push(e); }
  }
  const lista = [], secc = [], puestos = new Set();
  const poner = (arr, texto) => {
    arr = arr.filter((e) => !puestos.has(e.p)); if (!arr.length) return;
    arr.forEach((e) => puestos.add(e.p));
    secc.push({ at: lista.length, texto: texto + " (" + arr.length.toLocaleString("es-ES") + ")" });
    lista.push(...arr.slice(0, MAX_RES).map((e) => ({ p: e.p })));
  };
  for (const [nombre, es] of [...musicos].sort((a, b) => b[1].length - a[1].length).slice(0, 2)) poner(es.slice().sort(porAnyo), "Temas de " + esc(nombre));
  poner(cpcCat.emu.filter(vale).sort(porAnyo), "Emulados · chip AY");
  if (modo !== "original") poner(cpcCat.grab.filter(vale).sort(porAnyo), "Solo en grabación · MP3 en KHInsider");
  pintarLista(lista, "Nada con eso en el Amstrad.", secc);
}
function pintarCarpetaCpc() {
  const raiz = `<button data-c="cpc/">Amstrad CPC</button>`;
  if (!cpcCat) { $("ruta").innerHTML = raiz; return pintarLista([], "Cargando el catálogo del Amstrad…"); }
  const partes = carpetaCpc.split("/").filter(Boolean), tipo = partes[1] || "", val = partes[2] ? decodeURIComponent(partes[2]) : "";
  const nombres = { l: "De la A a la Z", a: "Por año", e: "Por editora o grupo", m: "Por músico", g: "Solo en grabación" };
  const iconos = { l: "🔤", a: "📅", e: "🏷️", m: "🎤", g: "💿" };
  $("ruta").innerHTML = raiz + (tipo ? ` › <button data-c="cpc/${tipo}/">${nombres[tipo]}</button>` : "") + (val ? " › " + esc(val) : "");
  const dir = (c, icono, titulo, sub) => `<li class="dir" data-c="${esc(c)}"><span>${icono}</span><div class="txt"><b>${esc(titulo)}</b><small>${sub}</small></div></li>`;
  if (!tipo) {
    ultimaLista = [];
    $("lista").innerHTML = dir("cpc/l/", "🔤", "De la A a la Z", (cpcCat.emu.length + cpcCat.grab.length).toLocaleString("es-ES") + " juegos, demos y producciones")
      + dir("cpc/a/", "📅", "Por año", "De 1984 a hoy")
      + dir("cpc/e/", "🏷️", "Por editora o grupo", "Ocean, Dinamic, Ere Informatique… y los grupos de la demoscene")
      + dir("cpc/m/", "🎤", "Por músico", "David Whittaker, Jason C. Brooke, César Astudillo…")
      + dir("cpc/g/", "💿", "Solo en grabación", cpcCat.grab.length.toLocaleString("es-ES") + " juegos sin versión emulada, con su grabación en KHInsider");
    return;
  }
  const letra = (e) => { const c = norm(e.titulo).replace(/^[^a-z0-9]+/, "")[0] || "#"; return /[a-z]/.test(c) ? c.toUpperCase() : "#"; };
  const fuente = tipo === "g" ? cpcCat.grab : tipo === "l" ? cpcCat.emu.concat(cpcCat.grab) : cpcCat.emu;
  const grupoDe = { l: letra, g: letra, a: (e) => e.anyo || "Sin año", e: (e) => e.editora, m: (e) => e.musica }[tipo];
  const grupos = new Map();
  for (const e of fuente) { const g = grupoDe(e); if (!g) continue; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(e); }
  if (val) {
    const alfa = (a, b) => a.titulo.localeCompare(b.titulo, "es", { sensitivity: "base" });
    const es = (grupos.get(val) || []).slice().sort(tipo === "e" || tipo === "m" ? (a, b) => (+a.anyo || 9999) - (+b.anyo || 9999) || alfa(a, b) : alfa);
    return pintarLista(es.map((e) => ({ p: e.p })), "Nada aquí.");
  }
  ultimaLista = [];
  let gs = [...grupos];
  const filtro = norm(textoFiltro);
  if (tipo === "e" || tipo === "m") {
    $("cabecera").innerHTML = `<div class="barra" style="padding:0"><input id="filtro-cpc" type="search" placeholder="${tipo === "e" ? "Filtrar editoras y grupos…" : "Filtrar músicos…"}" value="${esc(textoFiltro)}" style="flex:1;background:var(--panel);border:1px solid var(--linea);border-radius:10px;padding:8px 12px;color:var(--texto)"></div>`;
    $("filtro-cpc").oninput = () => { const pos = $("filtro-cpc").selectionStart; pintar(); const f = $("filtro-cpc"); f.focus(); f.setSelectionRange(pos, pos); };
    gs = gs.filter(([g]) => !filtro || norm(g).includes(filtro)).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  } else gs.sort((a, b) => String(a[0]).localeCompare(String(b[0]), "es", { numeric: true }));
  const unidad = tipo === "g" ? ["juego", "juegos"] : ["música", "músicas"];
  $("lista").innerHTML = gs.slice(0, 400).map(([g, es]) => dir(`cpc/${tipo}/${encodeURIComponent(g)}/`, iconos[tipo], g, es.length.toLocaleString("es-ES") + " " + unidad[es.length === 1 ? 0 : 1])).join("")
    + (gs.length > 400 ? `<li class="vacio">Se muestran los 400 con más músicas. Escribe arriba para buscar los demás.</li>` : "");
}
function pintarFichaCpc(ancho) {
  const p = actual.p, e = cpcPor.get(p); if (!e) return;
  if (!esDemoCpc(e) && (!fichaDe || fichaDe.p !== p)) pedirFicha(p, cabeceras.get(p));
  const fd = fichaDe && fichaDe.p === p ? fichaDe : {};
  const html = htmlFichaCpc(e, fd.f, fd), po = portadaCpc(e), img = po ? po.caja || po.titulo || po.captura : "";
  mostrarFicha(html, img, ancho);
}

// ---------- Vistas ----------
let vista = leer("vista", "buscar"), modo = leer("modo", "todo"), carpeta = "/", ultimaLista = [], listaAbierta = null, compartido = null;
if (vista === "favoritos") vista = "listas";
function fila(it, i, opc) {
  if (esGrab(it.p)) return filaGrab(it, i);
  const p = it.p, song = it.s, c = it.c; opc = opc || {};
  const v = c || (song ? versionDe(p, song) : versionDe(p, 0) || versionDe(p, 1));
  const n0 = subtemas(p);
  const fav = favs.some((f) => f.p === p && (f.s || 0) === (song || 0));
  const n = song ? null : n0;
  const d = duracion(p, song || 1);
  const sonando = actual && actual.p === p && (!song || actual.song === song);
  return `<li class="tema${sonando ? " on" : ""}" data-i="${i}">
    ${opc.asa ? `<span class="asa" aria-label="Arrastrar para ordenar">≡</span>` : ""}
    <button class="play" data-i="${i}" aria-label="Reproducir">${sonando && reproduciendo ? "❚❚" : "▶"}</button>
    <div class="txt" data-i="${i}"><b>${esc(tituloDe(p))}${song && n0 > 1 ? " · tema " + song : ""}</b><small>${esc(autorDe(p))}${pubDe(p) ? " · " + esc(pubDe(p)) : ""}${n > 1 ? " · " + n + " temas" : ""}${d ? " · " + mmss(d) : ""}${!v && tipoDe(p) === "remix" ? ' · <span class="etq">remix</span>' : ""}${opc.cuando && it.t ? " · " + cuando(it.t) : ""}</small>${v ? `<small class="ver">${esc(textoVersion(v))}</small>` : ""}</div>
    ${esMia(p) ? `<button class="editar" data-editar="${i}" aria-label="Editar en Componer" title="Editar en Componer">✎</button>` : ""}
    <button class="mas" data-lista="${i}" aria-label="Añadir a una lista" title="Añadir a una lista">+</button>
    <button class="estrella${fav ? " si" : ""}" data-fav="${i}" aria-label="Favorito">${fav ? "★" : "☆"}</button>
    ${opc.quitar ? `<button class="quitar" data-quitar="${i}" aria-label="Quitar de la lista" title="Quitar de la lista">✕</button>` : ""}</li>`;
}
function cuando(t) {
  const d = new Date(t), hoy = new Date();
  return d.toDateString() === hoy.toDateString() ? "hoy " + d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}
function pintarLista(items, vacio, secciones, opc) {
  // En «Buscar», tus canciones de Componer que coinciden salen primero, en las dos máquinas.
  const q = vista === "buscar" ? norm($("q").value.trim()) : "";
  if (q.length >= 2 && !compartido) {
    const pal = q.split(/\s+/);
    const m = miasLista().filter((it) => { const k = norm(tituloDe(it.p) + " " + autorDe(it.p)); return pal.every((w) => k.includes(w)); });
    if (m.length) {
      const resto = (secciones || []).map((s) => ({ ...s, at: s.at + m.length }));
      if (items.length && !resto.some((s) => s.at === m.length)) resto.push({ at: m.length, texto: maquina === "cpc" ? "Amstrad CPC" : "Commodore 64" });
      items = [...m, ...items]; secciones = [{ at: 0, texto: "Tus canciones de Componer (" + m.length + ")" }, ...resto];
    }
  }
  ultimaLista = items;
  const titulo = (i) => (secciones || []).filter((s) => s.at === i).map((s) => `<li class="seccion">${s.texto}</li>`).join("");
  $("lista").innerHTML = items.length ? items.map((it, i) => titulo(i) + fila(it, i, opc)).join("") : `<li class="vacio">${vacio}</li>`;
}
let textoFiltro = "", sitioFiltro = "";
function pintar() {
  document.querySelectorAll("#vistas button").forEach((b) => b.classList.toggle("on", b.dataset.v === vista));
  $("buscador").hidden = vista !== "buscar";
  document.querySelectorAll("#modos button").forEach((b) => b.classList.toggle("on", b.dataset.m === modo));
  $("ruta").hidden = vista !== "explorar";
  // Lo escrito en «Filtrar…» se recoge antes de vaciar la cabecera, y solo vale para la misma pantalla.
  const campoF = $("filtro-cpc") || $("filtro-ed"), dondeF = maquina + "|" + vista + "|" + carpeta;
  textoFiltro = campoF && dondeF === sitioFiltro ? campoF.value : ""; sitioFiltro = dondeF;
  $("cabecera").innerHTML = "";
  if (vista === "buscar") return maquina === "cpc" ? pintarBusquedaCpc() : pintarBusqueda();
  if (vista === "explorar") return maquina === "cpc" ? pintarCarpetaCpc() : pintarCarpeta();
  if (vista === "listas") return pintarListas();
  if (vista === "locales") {
    pintarLista([...locales.keys()].map((n) => ({ p: "local:" + n })), "Aquí suenan los archivos .sid que tengas en tu dispositivo.");
    $("lista").insertAdjacentHTML("afterbegin", `<li class="accion"><button class="icono" data-abrir>Abrir archivos .sid…</button></li>`);
  }
}
function pintarBusqueda() {
  const q = norm($("q").value.trim());
  if (!paths.length) return pintarLista([], "El catálogo aún no está disponible.");
  if (compartido && !q) return pintarLista([compartido], "", [{ at: 0, texto: "Te han pasado este tema · pulsa ▶ para escucharlo" }]);
  const pal = q.split(/\s+/), res = [];
  if (modo === "original") {
    if (!stil.size) return pintarLista([], "Cargando la lista de versiones de la HVSC…");
    if (q.length < 2) return pintarLista([], "Escribe el compositor o el tema original. Por ejemplo: <i>Jarre</i>, <i>Vangelis</i>, <i>Bach</i> o <i>Axel F</i>.");
    for (const [p, vs] of stil) {
      if (!porRuta.has(p)) continue;
      for (const v of vs) {
        const k = norm(v.t + " " + v.a);
        if (pal.every((w) => k.includes(w))) res.push({ p, s: v.s || undefined, c: v });
      }
      if (res.length >= MAX_RES) break;
    }
    pedirCabeceras(res.slice(0, 60));
    return pintarLista(res, "Ninguna versión de eso en la HVSC.");
  }
  if (q.length < 2) return pintarLista([], "Escribe un título, un músico o un juego. Por ejemplo: <i>Hubbard</i>, <i>Commando</i> o <i>Last Ninja</i>.");
  const porAnyo = (a, b) => (/^\/DEMOS\//.test(a.p) - /^\/DEMOS\//.test(b.p)) || (anyoDe(a.p) || 9999) - (anyoDe(b.p) || 9999) || tituloDe(a.p).localeCompare(tituloDe(b.p));
  // Primero, los músicos cuyo nombre coincide: su ficha y sus temas por año. Si
  // sobran palabras («hubbard commando»), solo los suyos con esas palabras en el título.
  const delMusico = [], yaPuestos = new Set();
  for (const [dir, m] of musicos_()) {
    const enNombre = pal.filter((w) => w.length >= 3 && m.clave.includes(w)), resto = pal.filter((w) => !enNombre.includes(w));
    if (!enNombre.length) continue;
    const temas = m.temas.filter((p) => resto.every((w) => norm(tituloDe(p) + " " + ((cabeceras.get(p) || {}).titulo || "")).includes(w)));
    if (!temas.length) continue;
    const exacto = m.clave === norm(pal.join(" ")) || m.clave === norm(pal.slice().reverse().join(" "));
    delMusico.push({ dir, m, temas: temas.map((p) => ({ p })).sort(porAnyo), exacto, resto });
  }
  delMusico.sort((a, b) => b.exacto - a.exacto || b.temas.length - a.temas.length);
  const gruposMusico = delMusico.slice(0, 3);
  gruposMusico.forEach((g) => g.temas.forEach((it) => yaPuestos.add(it.p)));
  // Después, tres grupos: temas originales con la palabra en el título (los más
  // antiguos primero, que suele ser el del juego), versiones y remixes, y el resto.
  const orig = [], vers = [], otros = [];
  for (let i = 0; i < claves.length; i++) {
    if (!pal.every((w) => claves[i].includes(w))) continue;
    const p = paths[i];
    if (yaPuestos.has(p)) continue;
    const vs = stil.get(p), v = vs && vs.find((x) => x.a && pal.every((w) => norm(x.t + " " + x.a).includes(w)));
    const enTitulo = pal.every((w) => norm(tituloDe(p) + " " + ((cabeceras.get(p) || {}).titulo || "")).includes(w));
    const tipo = tipoDe(p);
    // Un original con algún subtema versionado (Commando de Hubbard incluye el tema
    // de la recreativa) sigue siendo un original si la palabra está en su título.
    if (enTitulo && tipo === "original") orig.push({ p });
    else if (v) vers.push({ p, s: v.s || undefined, c: v });
    else if (tipo !== "original") (enTitulo ? vers : otros).push({ p });
    else otros.push({ p });
  }
  orig.sort(porAnyo); vers.sort(porAnyo);
  const lista = [], secc = [];
  const poner = (arr, texto) => { if (!arr.length) return; secc.push({ at: lista.length, texto: texto + " (" + arr.length.toLocaleString("es-ES") + ")" }); lista.push(...arr.slice(0, MAX_RES)); };
  for (const g of gruposMusico) poner(g.temas, "Temas de " + esc(g.m.nombre) + (g.resto.length ? " con «" + esc(g.resto.join(" ")) + "» en el título" : ""));
  poner(orig, "Originales con «" + esc($("q").value.trim()) + "» en el título");
  poner(vers, "Versiones y remixes");
  poner(otros, "Otras coincidencias");
  if (!indice) pedirCabeceras(gruposMusico.flatMap((g) => g.temas.slice(0, 40)).concat(orig.slice(0, 60), vers.slice(0, 30)));
  pintarLista(lista, "Nada con eso.", secc);
  // Fila con la ficha de cada músico que coincide, arriba de todo.
  if (delMusico.length) {
    const filas = delMusico.slice(0, 6).map(({ dir, m }) => {
      const as = m.temas.map(anyoDe).filter(Boolean).sort((a, b) => a - b);
      return `<li class="musico" data-musico="${esc(dir)}"><span>🎤</span><div class="txt"><b>${esc(m.nombre)}</b><small>${m.temas.length.toLocaleString("es-ES")} ${m.temas.length === 1 ? "tema" : "temas"}${as.length ? " · " + as[0] + (as[as.length - 1] !== as[0] ? "–" + as[as.length - 1] : "") : ""} · ver su ficha</small></div><span class="flecha">›</span></li>`;
    }).join("");
    $("lista").insertAdjacentHTML("afterbegin", `<li class="seccion">${delMusico.length === 1 ? "Músico" : "Músicos"}</li>` + filas);
  }
}

// Explorar: carpetas de la HVSC y carpetas virtuales (originales, año, editora).
let anyos = null, editoras = null;
function agrupar() {
  if (anyos) return;
  anyos = new Map(); editoras = new Map();
  for (const p of paths) {
    const a = anyoDe(p); if (a) { if (!anyos.has(a)) anyos.set(a, []); anyos.get(a).push({ p }); }
    const e = editoraDe(p); if (e && !/^<\?>$/.test(e)) {
      const k = claveNombre(e); if (!k) continue;
      if (!editoras.has(k)) editoras.set(k, { nombres: new Map(), items: [] });
      const g = editoras.get(k); g.items.push({ p }); g.nombres.set(e, (g.nombres.get(e) || 0) + 1);
    }
  }
}
const nombreEditora = (g) => [...g.nombres].sort((a, b) => b[1] - a[1])[0][0];
function pintarVirtual() {
  const raiz = `<button data-c="/">HVSC</button> › `;
  if (carpeta.startsWith("@")) {
    const k = carpeta.slice(2).replace(/\/$/, ""), o = k && originales.get(k);
    $("ruta").innerHTML = raiz + `<button data-c="@/">Versiones</button>` + (o ? " › " + esc(o.nombre) : "");
    if (!stil.size) return pintarLista([], "Cargando la lista de versiones de la HVSC…");
    if (o) return pintarLista(o.items.slice().sort((a, b) => a.c.t.localeCompare(b.c.t)), "");
    ultimaLista = [];
    $("lista").innerHTML = [...originales].sort((a, b) => a[1].nombre.localeCompare(b[1].nombre, "es", { sensitivity: "base" })).map(([key, v]) =>
      `<li class="dir" data-c="@/${esc(key)}/"><span>🎼</span><div class="txt"><b>${esc(v.nombre)}</b><small>${v.items.length} ${v.items.length === 1 ? "versión" : "versiones"}</small></div></li>`).join("");
    return;
  }
  const esAnyo = carpeta.startsWith("#a"), k = carpeta.slice(3).replace(/\/$/, "");
  if (!indice) {
    $("ruta").innerHTML = raiz + (esAnyo ? "Por año" : "Por editora");
    ultimaLista = [];
    $("lista").innerHTML = `<li class="vacio">El índice de años y editoras de la HVSC aún no está listo. Se crea solo en GitHub una vez al mes; si acabas de instalar esta versión, estará en unos minutos.</li>`;
    return;
  }
  agrupar();
  if (esAnyo) {
    $("ruta").innerHTML = raiz + `<button data-c="#a/">Por año</button>` + (k ? " › " + esc(k) : "");
    if (k) return pintarLista((anyos.get(+k) || []).slice().sort((a, b) => autorDe(a.p).localeCompare(autorDe(b.p)) || tituloDe(a.p).localeCompare(tituloDe(b.p))).slice(0, 2000), "");
    ultimaLista = [];
    $("lista").innerHTML = [...anyos].sort((a, b) => a[0] - b[0]).map(([a, v]) =>
      `<li class="dir" data-c="#a/${a}/"><span>📅</span><div class="txt"><b>${a}</b><small>${v.length.toLocaleString("es-ES")} ${v.length === 1 ? "tema" : "temas"}</small></div></li>`).join("");
    return;
  }
  const g = k && editoras.get(k);
  $("ruta").innerHTML = raiz + `<button data-c="#e/">Por editora</button>` + (g ? " › " + esc(nombreEditora(g)) : "");
  if (g) return pintarLista(g.items.slice().sort((a, b) => (anyoDe(a.p) || 9999) - (anyoDe(b.p) || 9999) || tituloDe(a.p).localeCompare(tituloDe(b.p))), "");
  ultimaLista = [];
  const filtro = norm(textoFiltro);
  const todas = [...editoras].sort((a, b) => b[1].items.length - a[1].items.length || nombreEditora(a[1]).localeCompare(nombreEditora(b[1])));
  const vistas = (filtro ? todas.filter(([key]) => key.includes(filtro)) : todas).slice(0, 400);
  $("cabecera").innerHTML = `<div class="barra" style="padding:0"><input id="filtro-ed" type="search" placeholder="Filtrar editoras y grupos…" value="${esc(textoFiltro)}" style="flex:1;background:var(--panel);border:1px solid var(--linea);border-radius:10px;padding:8px 12px;color:var(--texto)"></div>`;
  $("filtro-ed").oninput = () => { const pos = $("filtro-ed").selectionStart; pintar(); const f = $("filtro-ed"); f.focus(); f.setSelectionRange(pos, pos); };
  $("lista").innerHTML = vistas.map(([key, v]) =>
    `<li class="dir" data-c="#e/${esc(key)}/"><span>🏷️</span><div class="txt"><b>${esc(nombreEditora(v))}</b><small>${v.items.length.toLocaleString("es-ES")} temas</small></div></li>`).join("")
    + (todas.length > 400 && !filtro ? `<li class="vacio">Se muestran las 400 con más temas. Escribe arriba para buscar las demás.</li>` : "");
}
function pintarCarpeta() {
  if (/^[@#]/.test(carpeta)) return pintarVirtual();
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
  if (indice) temas.sort((a, b) => (anyoDe(a.p) || 9999) - (anyoDe(b.p) || 9999) || tituloDe(a.p).localeCompare(tituloDe(b.p)));
  ultimaLista = temas;
  if (!indice) pedirCabeceras(temas.slice(0, 150));
  if (carpeta.startsWith("/MUSICIANS/") && partes.length === 3) pintarMusico(carpeta, temas);
  const enMusicos = carpeta.startsWith("/MUSICIANS/") && partes.length === 2;
  const htmlDirs = [...dirs.keys()].sort((a, b) => a.localeCompare(b)).map((d) =>
    `<li class="dir" data-c="${esc(carpeta + d + "/")}"><span>📁</span><div class="txt"><b>${esc(nombres[d] || (enMusicos ? nombrePersona(d) : d.replace(/_/g, " ")))}</b><small>${dirs.get(d).toLocaleString("es-ES")} ${dirs.get(d) === 1 ? "tema" : "temas"}</small></div></li>`).join("");
  const virtuales = carpeta === "/" ? [
    `<li class="dir" data-c="@/"><span>🎼</span><div class="txt"><b>Versiones</b><small>${stil.size ? originales.size.toLocaleString("es-ES") + " compositores y grupos versionados en el C64" : "Temas de otros autores que sonaron en el C64"}</small></div></li>`,
    `<li class="dir" data-c="#a/"><span>📅</span><div class="txt"><b>Por año</b><small>Toda la colección ordenada por año de publicación</small></div></li>`,
    `<li class="dir" data-c="#e/"><span>🏷️</span><div class="txt"><b>Por editora o grupo</b><small>Ocean, Thalamus, Elite… y los grupos de la demoscene</small></div></li>`].join("") : "";
  $("lista").innerHTML = htmlDirs + virtuales + temas.map((t, i) => fila(t, i)).join("");
}

// Mis listas: favoritos, historial y listas propias.
function listaPorId(id) {
  if (id === "favs") return { id, nombre: "Favoritos", items: favs, fija: true };
  if (id === "hist") return { id, nombre: "Historial", items: historial, fija: true, historial: true };
  if (id === "mias") return { id, nombre: "Mis canciones", items: miasLista(), fija: true, mias: true };
  return listas.find((l) => l.id === id) || null;
}
function pintarListas() {
  const l = listaAbierta && listaPorId(listaAbierta);
  if (!l) {
    listaAbierta = null; ultimaLista = [];
    const filaL = (id, icono, nombre, n) => `<li class="dir" data-listaid="${id}"><span>${icono}</span><div class="txt"><b>${esc(nombre)}</b><small>${n} ${n === 1 ? "tema" : "temas"}</small></div></li>`;
    $("cabecera").innerHTML = `<div class="cab"><div class="acciones" style="margin:0">
      <button class="mini" data-accion="nueva-lista">+ Nueva lista</button>
      <button class="mini" data-accion="importar-m3u">Importar .m3u</button></div></div>`;
    $("lista").innerHTML = filaL("favs", "★", "Favoritos", favs.length) + filaL("hist", "🕘", "Historial", historial.length) + filaL("mias", "♫", "Mis canciones · Componer", miasLista().length)
      + listas.map((x) => filaL(x.id, "♫", x.nombre, x.items.length)).join("")
      + (listas.length ? "" : `<li class="vacio">Crea listas con «+ Nueva lista» o con el botón + de cualquier tema.</li>`);
    return;
  }
  if (l.mias) {
    $("cabecera").innerHTML = `<div class="cab"><h2>Mis canciones</h2><p>${l.items.length} ${l.items.length === 1 ? "canción" : "canciones"} · las que haces en la pestaña ♫ Componer</p>
      <div class="acciones">
        <button class="mini" data-accion="volver-listas">← Mis listas</button>
        ${l.items.length ? `<button class="mini" data-accion="tocar-lista">▶ Reproducir</button><button class="mini" data-accion="mezclar-lista">🔀 Aleatorio</button>` : ""}
        <button class="mini" data-accion="abrir-componer">♫ Abrir Componer</button>
      </div></div>`;
    return pintarLista(l.items, "Aún no tienes canciones. Hazlas en la pestaña <b>♫ Componer</b>: se guardan solas y aparecen aquí.", null, {});
  }
  $("cabecera").innerHTML = `<div class="cab"><h2>${esc(l.nombre)}</h2><p>${l.items.length} ${l.items.length === 1 ? "tema" : "temas"}${l.historial ? " · lo último que has escuchado" : " · arrastra ≡ para ordenar"}</p>
    <div class="acciones">
      <button class="mini" data-accion="volver-listas">← Mis listas</button>
      <button class="mini" data-accion="tocar-lista">▶ Reproducir</button>
      <button class="mini" data-accion="mezclar-lista">🔀 Aleatorio</button>
      ${l.items.length ? `<button class="mini" data-accion="exportar-m3u">Exportar .m3u</button>` : ""}
      ${l.fija ? "" : `<button class="mini" data-accion="renombrar-lista">Renombrar</button><button class="mini" data-accion="borrar-lista">Borrar lista</button>`}
      ${l.historial && l.items.length ? `<button class="mini" data-accion="vaciar-historial">Vaciar historial</button>` : ""}
    </div></div>`;
  pintarLista(l.items.slice(), l.historial ? "Todavía no has escuchado nada." : "Esta lista está vacía. Añade temas con el botón + de cualquier tema.", null,
    { asa: !l.historial, quitar: true, cuando: l.historial });
  if (!indice) pedirCabeceras(l.items.slice(0, 80));
}
function guardarLista(id) { cambiado(id === "favs" ? "favs" : id === "hist" ? "historial" : "listas"); }

// Ordenar arrastrando el asa ≡ (ratón y dedo).
function activarArrastre() {
  let fila = null, marcador = null;
  $("lista").addEventListener("pointerdown", (e) => {
    const asa = e.target.closest(".asa"); if (!asa || !listaAbierta) return;
    e.preventDefault(); fila = asa.closest("li"); fila.classList.add("arrastrando");
    asa.setPointerCapture(e.pointerId); marcador = e.pointerId;
  });
  $("lista").addEventListener("pointermove", (e) => {
    if (!fila || e.pointerId !== marcador) return;
    const bajo = document.elementFromPoint(e.clientX, e.clientY), otra = bajo && bajo.closest("#lista li.tema");
    if (!otra || otra === fila) return;
    const r = otra.getBoundingClientRect();
    otra.parentNode.insertBefore(fila, e.clientY < r.top + r.height / 2 ? otra : otra.nextSibling);
  });
  const soltar = () => {
    if (!fila) return;
    fila.classList.remove("arrastrando");
    const orden = [...$("lista").querySelectorAll("li.tema")].map((li) => +li.dataset.i);
    const l = listaPorId(listaAbierta); fila = null;
    if (!l) return;
    const nuevos = orden.map((i) => l.items[i]);
    l.items.splice(0, l.items.length, ...nuevos);
    guardarLista(l.id); pintar();
  };
  $("lista").addEventListener("pointerup", soltar);
  $("lista").addEventListener("pointercancel", soltar);
}

// Añadir a una lista
let paraLista = null;
function abrirDialogoLista(it) {
  paraLista = { p: it.p, s: it.s };
  $("dlg-lista-tema").textContent = tituloDe(it.p) + (it.s && subtemas(it.p) > 1 ? " · tema " + it.s : "") + " — " + autorDe(it.p);
  pintarDialogoLista(); $("dlg-lista-nueva").value = ""; $("dlg-lista").showModal();
}
function pintarDialogoLista() {
  const esta = (l) => l.items.some((x) => x.p === paraLista.p && (x.s || 0) === (paraLista.s || 0));
  $("dlg-lista-listas").innerHTML = listas.length ? listas.map((l) => `<li><label class="check"><input type="checkbox" data-id="${l.id}"${esta(l) ? " checked" : ""}> ${esc(l.nombre)} <small style="color:var(--suave)">(${l.items.length})</small></label></li>`).join("")
    : `<li style="color:var(--suave)">Aún no tienes listas: crea una abajo.</li>`;
}
function alternarEnLista(id, poner) {
  const l = listas.find((x) => x.id === id); if (!l || !paraLista) return;
  const i = l.items.findIndex((x) => x.p === paraLista.p && (x.s || 0) === (paraLista.s || 0));
  if (poner && i < 0) l.items.push(limpio(paraLista)); else if (!poner && i >= 0) l.items.splice(i, 1);
  cambiado("listas");
}

// Listas en formato .m3u (las entiende cualquier reproductor de SID).
function exportarM3u(l) {
  const lineas = ["#EXTM3U", "#PLAYLIST:" + l.nombre];
  for (const it of l.items) {
    if (it.p.startsWith("local:")) continue;
    lineas.push(`#EXTINF:${Math.round(duracion(it.p, it.s || 1) || -1)},${autorDe(it.p)} - ${tituloDe(it.p)}`);
    if (it.s) lineas.push("#SUBTUNE:" + it.s);
    lineas.push(HVSC + it.p.split("/").map(encodeURIComponent).join("/"));
  }
  descargar(new Blob([lineas.join("\n") + "\n"], { type: "audio/x-mpegurl" }), (l.nombre || "lista").replace(/[\\/:*?"<>|]+/g, " ") + ".m3u");
}
function importarM3u(txt, nombreArchivo) {
  const items = []; let sub = 0, nombre = nombreArchivo.replace(/\.m3u8?$/i, "");
  for (let linea of txt.split(/\r?\n/)) {
    linea = linea.trim(); if (!linea) continue;
    if (linea.startsWith("#PLAYLIST:")) { nombre = linea.slice(10).trim() || nombre; continue; }
    const m = /^#SUBTUNE:(\d+)/.exec(linea); if (m) { sub = +m[1]; continue; }
    if (linea.startsWith("#")) continue;
    let p = decodeURIComponent(linea.replace(/\\/g, "/"));
    const k = p.search(/\/(MUSICIANS|GAMES|DEMOS)\//i);
    if (k < 0) { sub = 0; continue; }
    p = p.slice(k).replace(/^\/musicians\//i, "/MUSICIANS/").replace(/^\/games\//i, "/GAMES/").replace(/^\/demos\//i, "/DEMOS/");
    const s2 = /[?#&](?:s|subtune)=(\d+)/.exec(p); if (s2) { sub = +s2[1]; p = p.replace(/[?#].*$/, ""); }
    if (porRuta.has(p)) items.push(sub ? { p, s: sub } : { p });
    sub = 0;
  }
  if (!items.length) return avisar("No he encontrado temas de la HVSC en ese archivo.");
  const l = { id: nuevoId(), nombre, items };
  listas.push(l); cambiado("listas");
  listaAbierta = l.id; vista = "listas"; pintar();
  avisar("Lista «" + nombre + "» importada con " + items.length + " temas.");
}
function descargar(blob, nombre) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// ---------- Audio ----------
const workerSid = new Worker("worker.js", { type: "module" });
let workerCpc = null, worker = workerSid;
let workerMia = null;
function motorDe(p) {
  if (esMia(p)) { if (!workerMia) { workerMia = new Worker("worker-cancion.js", { type: "module" }); workerMia.onmessage = alMensaje; } return workerMia; }
  if (!esCpc(p)) return workerSid;
  if (!workerCpc) { workerCpc = new Worker("worker-cpc.js", { type: "module" }); workerCpc.onmessage = alMensaje; }
  return workerCpc;
}
// Lo que necesita cada motor para cargar un tema (también para exportar a WAV).
function mensajeCarga(p, bytes, songIdx, desde, rate) {
  if (esMia(p)) return { cancion: cancionDe(p), desde: desde || 0, rate, silencios };
  if (esCpc(p)) {
    const e = cpcPor.get(p), c = cabeceras.get(p) || {};
    return { bytes: bytes.slice(0).buffer, tipo: e.id.startsWith("ym/") ? "reg" : "bin", tema: e.temas[songIdx][0], song: songIdx, songs: e.temas.length,
      textos: [e.titulo, e.musica, c.publicado], desde: desde || 0, rate, silencios };
  }
  return { bytes: bytes.slice(0).buffer, song: songIdx, motor: ajustes.motor, modelo: ajustes.modelo, desde: desde || 0, rate, silencios, filtro: filtroActual() };
}
let ctx = null, salida = null, analizador = null, audioEl = null, volPausa = null, tPausa = null;
let gen = 0, actual = null, cola = [], posCola = -1, reproduciendo = false;
let fuentes = [], tramos = [], siguienteAt = 0, generado = 0, pedidos = 0, fin = false, durActual = DURACION_DEF, lento = 0;
let silencios = [false, false, false, false];   // la cuarta voz solo existe en la Game Boy (Componer)
const bloque = () => Math.round(RATE * BLOQUE_S);
const filtroActual = () => (ajustes.motor === "residfp" && Math.abs(ajustes.curva - 0.5) > 0.001 ? { filter6581Curve: +ajustes.curva } : null);

function prepararAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  RATE = ctx.sampleRate || 44100;   // el emulador genera directamente a la frecuencia del dispositivo
  salida = ctx.createGain(); salida.gain.value = 0.9;
  analizador = ctx.createAnalyser(); analizador.fftSize = 2048; salida.connect(analizador);
  // Volumen propio de la pausa: baja en unos milisegundos antes de detener el sonido,
  // para que pausar no deje un chasquido ni un zumbido.
  volPausa = ctx.createGain(); salida.connect(volPausa);
  // En el móvil el sonido pasa por un elemento <audio>: así sigue sonando con la
  // pantalla apagada y aparecen los controles en la pantalla de bloqueo.
  const movil = /Android|iPhone|iPad/i.test(navigator.userAgent);
  if (movil && ctx.createMediaStreamDestination) {
    const dest = ctx.createMediaStreamDestination();
    volPausa.connect(dest);
    audioEl = new Audio(); audioEl.srcObject = dest.stream;
    audioEl.play().catch(() => { volPausa.disconnect(); volPausa.connect(ctx.destination); audioEl = null; });
  } else volPausa.connect(ctx.destination);
}
// Pausar: fundido de 40 ms y, después, se detienen el motor de sonido y, en el móvil,
// el reproductor del sistema (si no, repite el último trozo y suena «colgado»).
function pausarAudio() {
  if (!ctx) return;
  const t = ctx.currentTime, g = volPausa.gain;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 0.04);
  clearTimeout(tPausa);
  tPausa = setTimeout(() => { if (reproduciendo) return; ctx.suspend(); if (audioEl) audioEl.pause(); }, 70);
}
function reanudarAudio() {
  if (!ctx) return;
  clearTimeout(tPausa);
  if (audioEl && audioEl.paused) audioEl.play().catch(() => {});
  if (ctx.state === "suspended") ctx.resume();
  const t = ctx.currentTime, g = volPausa.gain;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(1, t + 0.03);
}
function pararFuentes() {
  fuentes.forEach((f) => { try { f.onended = null; f.stop(); } catch (e) {} });
  fuentes = []; tramos = []; pedidos = 0;
}
function tramoActual() {
  if (!ctx) return null;
  const t = ctx.currentTime;
  for (let i = tramos.length - 1; i >= 0; i--) if (t >= tramos[i].at) return tramos[i];
  return null;
}
function posicion() {
  if (!ctx || !tramos.length) return generado ? Math.min(generado / RATE, durActual) : 0;
  const tr = tramoActual(); if (!tr) return tramos[0].off;
  return Math.min(tr.off + Math.min(ctx.currentTime - tr.at, tr.dur), durActual);
}
function pedir() {
  if (!actual || fin || !ctx) return;
  while (pedidos < 3 && (siguienteAt - ctx.currentTime) + pedidos * BLOQUE_S < ADELANTO) {
    pedidos++; worker.postMessage({ t: "render", gen, frames: bloque() });
  }
}
function programar(pcm, ms, regs, regsF) {
  pedidos = Math.max(0, pedidos - 1);
  const frames = pcm.length / 2;
  if (!frames) { fin = true; comprobarFin(); return; }
  if (ms > frames / RATE * 1000 * 0.9) lento++;
  let n = frames;
  const falta = durActual * RATE - generado;
  if (falta <= n) { n = Math.max(1, Math.floor(falta)); fin = true; }
  const buf = ctx.createBuffer(2, n, RATE), L = buf.getChannelData(0), R = buf.getChannelData(1);
  for (let i = 0; i < n; i++) { L[i] = pcm[2 * i] / 32768; R[i] = pcm[2 * i + 1] / 32768; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(salida);
  const at = Math.max(siguienteAt, ctx.currentTime + 0.06);
  src.start(at);
  tramos.push({ at, off: generado / RATE, dur: n / RATE, regs, regsF });
  if (tramos.length > 80) tramos.splice(0, tramos.length - 80);
  siguienteAt = at + n / RATE; generado += n;
  fuentes.push(src);
  src.onended = () => { fuentes = fuentes.filter((f) => f !== src); pedir(); comprobarFin(); };
  pedir();
}
function comprobarFin() {
  if (fin && !fuentes.length && pedidos === 0 && reproduciendo) siguiente(true);
}
function alMensaje({ data: m }) {
  if (m.gen !== gen) return;
  if (m.t === "info") {
    actual.info = m;
    durActual = duracion(actual.p, m.song + 1, m.md5) || DURACION_DEF;
    if (actual.desde) generado = Math.floor(actual.desde * RATE);
    siguienteAt = ctx.currentTime + 0.05;
    anotarHistorial();
    pintarReproductor(); medios(); pedir();
  } else if (m.t === "pcm") programar(m.pcm, m.ms, m.regs, m.regsF);
  else if (m.t === "seeked") { siguienteAt = ctx.currentTime + 0.05; pedir(); }
  else if (m.t === "error") { avisar("No se ha podido reproducir: " + m.msg); reproduciendo = false; pintarReproductor(); }
}
workerSid.onmessage = alMensaje;

async function bytesDe(p) {
  if (p.startsWith("local:")) return locales.get(p.slice(6));
  if (esMia(p)) { miasCache = null; if (!cancionDe(p)) throw new Error("esa canción ya no está en Componer"); return new Uint8Array(0); }
  let url, gz = false;
  if (esCpc(p)) {
    await cargarCpc();
    const e = cpcPor.get(p); if (!e) throw new Error("no está en el catálogo del Amstrad");
    url = e.id.startsWith("ym/") ? new URL("cpc/" + e.id, location.href).href : cpcCat.base + e.id.split("/").map(encodeURIComponent).join("/");
    gz = e.id.endsWith(".gz");
  } else url = HVSC + p.split("/").map(encodeURIComponent).join("/");
  const b = await bajarGuardado(url);
  return gz ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()) : b;
}
async function bajarGuardado(url) {
  let cache = null; try { cache = await caches.open("sid-temas"); } catch (e) {}
  const c = cache && await cache.match(url);
  if (c) return new Uint8Array(await c.arrayBuffer());
  const r = await fetch(url);
  if (!r.ok) throw new Error("el servidor respondió " + r.status);
  const b = await r.arrayBuffer();
  if (cache) cache.put(url, new Response(b.slice(0)));
  return new Uint8Array(b);
}

// conCola: el tema viene de una lista (se recuerda si tenía subtema fijo).
async function tocar(p, song, desde, opc) {
  prepararAudio();
  reanudarAudio();
  pararFuentes(); gen++; fin = false; generado = 0; lento = 0;
  const g = gen;
  actual = { p, song: song || 0, local: p.startsWith("local:"), desde: desde || 0, fijo: !!(opc && opc.fijo) };
  tRayos = 0; if (!$("rayos").hidden) $("rayos").innerHTML = "<p>Escuchando…</p>";
  if (!fichaDe || fichaDe.p !== p) { fichaDe = null; fichaPedida = null; }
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
  worker = motorDe(p);
  if (esMia(p)) {
    pintarFicha(); actual.song = 1;
    worker.postMessage(Object.assign({ t: "load", gen }, mensajeCarga(p, bytes, 0, desde, RATE)));
    return;
  }
  if (esCpc(p)) {
    pintarFicha();
    const idx = song ? Math.min(song, subtemas(p)) - 1 : 0;
    actual.song = idx + 1;
    worker.postMessage(Object.assign({ t: "load", gen }, mensajeCarga(p, bytes, idx, desde, RATE)));
    return;
  }
  if (!actual.local && !(cabeceras.get(p) || {}).autor) cabeceras.set(p, Object.assign({}, cabeceras.get(p), leerCabecera(bytes) || {}));
  pintarFicha();
  const songIdx = song ? song - 1 : (() => { const v = new DataView(bytes.buffer, bytes.byteOffset); return Math.max(0, v.getUint16(0x10) - 1); })();
  actual.song = songIdx + 1;
  worker.postMessage(Object.assign({ t: "load", gen }, mensajeCarga(p, bytes, songIdx, desde, RATE)));
}
function anotarHistorial() {
  if (!actual || actual.local || actual.anotado) return;
  actual.anotado = true;
  const s = actual.info && actual.info.songs > 1 ? actual.song : undefined;
  const ult = historial[0];
  if (ult && ult.p === actual.p && (ult.s || 0) === (s || 0)) { ult.t = Date.now(); }
  else historial.unshift(limpio({ p: actual.p, s, t: Date.now() }));
  if (historial.length > 200) historial.length = 200;
  cambiado("historial");
  if (vista === "listas" && listaAbierta === "hist") repintarFilas();
}

function reproducirDe(lista, i) {
  radio = null;
  cola = lista.map((it) => ({ p: it.p, s: it.s })); posCola = i;
  const it = cola[i]; tocar(it.p, it.s, 0, { fijo: !!it.s });
}
// Siguiente: los demás temas del mismo archivo (si está activado), luego la cola;
// en ambos casos salta los más cortos que el límite elegido.
function siguiente(auto) {
  if (auto && sueno.alAcabar) { sueno.alAcabar = false; return detener(); }
  if (radio) return siguienteRadio();
  if (actual && actual.info && ajustes.subtemas && !actual.fijo && !actual.local) {
    for (let s = actual.song + 1; s <= actual.info.songs; s++) if (!esCorto(actual.p, s)) return tocar(actual.p, s, 0, { fijo: false });
  }
  for (let i = posCola + 1; i < cola.length; i++) {
    const it = cola[i];
    if (esGrab(it.p)) continue;
    if (esCorto(it.p, it.s) && !(it.s == null && subtemas(it.p) > 1 && ajustes.subtemas)) continue;
    posCola = i; return tocar(it.p, it.s, 0, { fijo: !!it.s });
  }
  if (auto) detener();
}
function detener() { reproduciendo = false; pararFuentes(); pintarReproductor(); repintarFilas(); medios(); }
function anterior() {
  if (posicion() > 4 || posCola <= 0 || radio) return saltar(0);
  posCola--; tocar(cola[posCola].p, cola[posCola].s, 0, { fijo: !!cola[posCola].s });
}
function alternar() {
  if (!actual) { if (ultimaLista.length) reproducirDe(ultimaLista, 0); return; }
  if (!reproduciendo) {
    if (fin && !fuentes.length) return tocar(actual.p, actual.song, 0, { fijo: actual.fijo });
    reproduciendo = true; reanudarAudio();
  } else { reproduciendo = false; pausarAudio(); }
  pintarReproductor(); repintarFilas(); medios();
}
// Saltar a un punto (también se usa para aplicar al instante voces y filtro).
function saltar(s, quieto) {
  if (!actual || !actual.info) return;
  s = Math.max(0, Math.min(s, durActual - 1));
  pararFuentes(); gen++; fin = false;
  generado = Math.floor(s * RATE);
  worker.postMessage({ t: "seek", gen, s, silencios, filtro: filtroActual() });
  if (!reproduciendo && !quieto) { reproduciendo = true; reanudarAudio(); }
  pintarReproductor();
}
// Voces y filtro: se vuelve a generar desde el punto actual para oír el cambio ya.
function aplicarAlMomento() {
  if (!actual || !actual.info) return;
  saltar(posicion(), !reproduciendo);
}
function cambiarSubtema(n) { if (actual) tocar(actual.p, n, 0, { fijo: true }); }
function alAzar() {
  if (maquina === "cpc") {
    if (!cpcCat) return;
    for (let i = 0; i < 20; i++) { const e = cpcCat.emu[Math.floor(Math.random() * cpcCat.emu.length)]; if (!esCorto(e.p, 1) || i === 19) return reproducirDe([{ p: e.p }], 0); }
    return;
  }
  if (!paths.length) return;
  for (let i = 0; i < 20; i++) {
    const p = paths[Math.floor(Math.random() * paths.length)];
    if (!esCorto(p, 1) || i === 19) return reproducirDe([{ p }], 0);
  }
}

// ---------- Radio ----------
let radio = null, radioFiltro = leer("radio", { musico: "", decada: "", editora: "", originales: false, sindemos: false });
function empezarRadio(f) {
  radioFiltro = f; guardar("radio", f);
  const m = norm(f.musico).split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
  const fuente = maquina === "cpc" ? (cpcCat ? cpcCat.emu.filter((e) => !f.sindemos || !esDemoCpc(e)).map((e) => e.p) : []) : paths;
  const base = fuente.filter((p) => (!f.sindemos || !p.startsWith("/DEMOS/")) && (!m.length || m.some((w) => norm(autorDe(p)).includes(w))));
  if (!base.length) return avisar("Ningún tema coincide con ese músico.");
  radio = { f, base, ed: norm(f.editora).trim() };
  cola = []; posCola = -1;
  siguienteRadio();
}
async function siguienteRadio() {
  const r = radio; if (!r) return;
  for (let intento = 0; intento < 60; intento++) {
    if (radio !== r) return;
    const p = r.base[Math.floor(Math.random() * r.base.length)];
    if (r.f.originales && tipoDe(p) !== "original") continue;
    if (esCorto(p, 1)) continue;
    if (r.f.decada || r.ed) {
      const c = indice || esCpc(p) ? cabeceras.get(p) || {} : await cabeceraDe(p);
      const a = anyoDe(p);
      if (r.f.decada && !(a >= +r.f.decada && a < +r.f.decada + 10)) continue;
      if (r.ed && !norm(c.publicado || "").includes(r.ed)) continue;
    }
    if (radio !== r) return;
    return tocar(p, 0, 0, { fijo: false });
  }
  avisar("La radio no encuentra temas con esos filtros. Prueba a quitar alguno.");
  radio = null; detener();
}

// ---------- Temporizador de apagado ----------
const sueno = { hasta: 0, alAcabar: false, t: null };
function ponerSueno(min) {
  quitarSueno();
  if (min === "fin") sueno.alAcabar = true;
  else { sueno.hasta = Date.now() + min * 60000; sueno.t = setTimeout(apagarPoco, Math.max(0, min * 60000 - 8000)); }
  pintarReproductor();
}
function quitarSueno() {
  clearTimeout(sueno.t); sueno.hasta = 0; sueno.alAcabar = false;
  if (salida && ctx) { salida.gain.cancelScheduledValues(ctx.currentTime); salida.gain.setValueAtTime(0.9, ctx.currentTime); }
  pintarReproductor();
}
function apagarPoco() {
  if (!ctx || !reproduciendo) { quitarSueno(); return; }
  salida.gain.setValueAtTime(salida.gain.value, ctx.currentTime);
  salida.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 8);
  sueno.t = setTimeout(() => { if (reproduciendo) alternar(); quitarSueno(); }, 8200);
}

// ---------- Voces y osciloscopio ----------
const NOTAS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function notaDe(hz) {
  if (hz < 16) return "—";
  const n = Math.round(12 * Math.log2(hz / 440)) + 57;
  return NOTAS[(n % 12 + 12) % 12] + Math.floor(n / 12);
}
function onda(ctrl) {
  const o = []; if (ctrl & 0x10) o.push("triangular"); if (ctrl & 0x20) o.push("sierra"); if (ctrl & 0x40) o.push("cuadrada"); if (ctrl & 0x80) o.push("ruido");
  return o.join("+") || "—";
}
function pintarVoces() {
  if ($("voces").hidden) return;
  const tr = tramoActual(), r = tr && tr.regs;
  const mia = esMia(actual.p);
  document.querySelectorAll(".voz").forEach((el) => {
    const v = +el.dataset.v;
    // Las canciones de Componer llaman a sus voces por su nombre (y la Game Boy tiene cuatro).
    el.hidden = v === 3 && !(mia && r && r.voces && r.voces.length > 3);
    el.querySelector("button").textContent = mia && r && r.voces && r.voces[v] ? r.voces[v].voz : "Voz " + (v + 1);
    el.classList.toggle("mudo", silencios[v]);
    el.querySelector("button").classList.toggle("on", !silencios[v]);
    if (!r) return;
    if (mia) {
      const x = r.voces && r.voces[v]; if (!x) return;
      el.querySelector(".luz").classList.toggle("on", x.suena && reproduciendo);
      el.querySelector(".nota").textContent = x.suena ? (x.bateria ? "" : notaDe(440 * Math.pow(2, (x.nota - 57) / 12)) + " · ") + (x.inst || "") : "—";
      return;
    }
    if (esCpc(actual.p)) {
      // AY: periodo de tono (reloj de 1 MHz / 16), volumen y mezclador (tono, ruido, envolvente).
      const per = r[v * 2] | ((r[v * 2 + 1] & 15) << 8), vol = r[8 + v] & 31, tono = !((r[7] >> v) & 1), ruido = !((r[7] >> (v + 3)) & 1);
      const suena = !!vol && (tono || ruido);
      el.querySelector(".luz").classList.toggle("on", suena && reproduciendo);
      el.querySelector(".nota").textContent = suena ? (tono && per ? notaDe(1e6 / (16 * per)) : "—") + " · " + [tono && "tono", ruido && "ruido", vol & 16 && "envolvente"].filter(Boolean).join("+") : "—";
      return;
    }
    const f = r[v * 7] | (r[v * 7 + 1] << 8), ctrl = r[v * 7 + 4];
    el.querySelector(".luz").classList.toggle("on", !!(ctrl & 1) && reproduciendo);
    el.querySelector(".nota").textContent = (ctrl & 0xf0 ? notaDe(f * RELOJ_PAL / 16777216) + " · " + onda(ctrl) : "—");
  });
  const cv = $("osc"), g = cv.getContext("2d");
  const w = Math.round(cv.clientWidth * (devicePixelRatio || 1)), h = Math.round(cv.clientHeight * (devicePixelRatio || 1));
  if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h;
  g.clearRect(0, 0, w, h);
  if (!analizador) return;
  const d = new Float32Array(analizador.fftSize); analizador.getFloatTimeDomainData(d);
  let inicio = 0; for (let i = 1; i < d.length / 2; i++) if (d[i - 1] < 0 && d[i] >= 0) { inicio = i; break; }
  const n = d.length / 2;
  g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--vivo") || "#b6f2ff"; g.lineWidth = 1.5 * (devicePixelRatio || 1);
  g.beginPath();
  for (let i = 0; i < n; i++) { const x = i / n * w, y = h / 2 - d[inicio + i] * h * 0.9; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
}

// ---------- Reproductor y pantalla de bloqueo ----------
function pintarReproductor() {
  const r = $("reproductor");
  r.hidden = !actual;
  if (!actual) return;
  const t = actual.info && actual.info.textos || [];
  $("r-titulo").textContent = t[0] || tituloDe(actual.p);
  $("r-autor").textContent = [t[1] || autorDe(actual.p), t[2]].filter(Boolean).join(" · ");
  const v = actual.local ? null : versionDe(actual.p, actual.song);
  $("r-version").hidden = !v; $("r-version").textContent = textoVersion(v);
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
  const mia = esMia(actual.p) && cancionDe(actual.p);
  $("r-editar").hidden = !esMia(actual.p);
  $("r-chip").textContent = mia ? (mia.maquina === "sid" ? "SID " + (mia.variante & 1 ? "8580" : "6581") + " · reSIDfp" : mia.maquina === "ay" ? "AY · ayumi" : "Game Boy · game-music-emu") + " · Componer"
    : esCpc(actual.p) ? (actual.info ? "AY-3-8912 · ayumi" : "Cargando…") : actual.info ? (ajustes.modelo === "auto" ? (mod && mod !== "UNKNOWN" && mod !== "ANY" ? mod.replace("MOS", "") : "6581") : ajustes.modelo.replace("MOS", "")) + " · " + (ajustes.motor === "residfp" ? "reSIDfp" : "SIDLite") : "Cargando…";
  $("lento").hidden = esCpc(actual.p) || esMia(actual.p) || !(lento > 8 && ajustes.motor === "residfp");
  $("radio-on").hidden = !radio;
  $("r-sueno").classList.toggle("on", !!(sueno.hasta || sueno.alAcabar));
  $("r-lista").disabled = $("r-compartir").disabled = $("r-wav").disabled = actual.local;
  pintarFicha();
}
// «¿Cómo está hecho?»: se actualiza unas tres veces por segundo con los últimos 1,6 s de registros.
let tRayos = 0;
function framesRecientes(seg) {
  if (!ctx) return [];
  const t = ctx.currentTime, out = [];
  for (const tr of tramos) {
    const F = tr.regsF; if (!F || !F.length) continue;
    for (let k = 0; k < F.length; k++) { const at = tr.at + (k + 1) / F.length * tr.dur; if (at <= t && at >= t - seg) out.push(F[k]); }
  }
  return out;
}
function pintarRayos() {
  if ($("rayos").hidden || $("voces").hidden || !actual) return;
  const ahora = performance.now(); if (ahora - tRayos < 350) return; tRayos = ahora;
  if (!reproduciendo) return;
  const tipo = esMia(actual.p) ? "mia" : esCpc(actual.p) ? "cpc" : "sid";
  $("rayos").innerHTML = explicar(framesRecientes(1.6), tipo, ["Voz 1", "Voz 2", "Voz 3"]);
}
function tic() {
  if (actual) {
    const p = posicion();
    $("r-pos").textContent = mmss(p); $("r-dur").textContent = mmss(durActual);
    if (!arrastrando) $("r-barra").value = Math.round(p / durActual * 1000);
    $("r-sueno").textContent = sueno.hasta ? "⏾ " + mmss((sueno.hasta - Date.now()) / 1000) : sueno.alAcabar ? "⏾ al acabar" : "⏾";
    pintarVoces(); pintarRayos();
  }
  requestAnimationFrame(tic);
}
function medios() {
  if (!("mediaSession" in navigator) || !actual) return;
  const t = actual.info && actual.info.textos || [];
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t[0] || tituloDe(actual.p), artist: t[1] || autorDe(actual.p), album: esMia(actual.p) ? "Componer" : esCpc(actual.p) ? "Amstrad CPC" : t[2] || "Commodore 64",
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
function repintarFilas() { const y = $("rollo").scrollTop; if (vista === "explorar" && /^#e\//.test(carpeta) && carpeta.length <= 3) return; pintar(); $("rollo").scrollTop = y; }
function avisar(txt) { const a = $("aviso"); a.hidden = false; a.textContent = txt; a.classList.toggle("info", !/^No |^La radio no|^Ningún/.test(txt)); clearTimeout(avisar.t); avisar.t = setTimeout(() => { if (paths.length) a.hidden = true; }, 8000); }
function alternarFav(p, s) {
  s = s || 0;
  const i = favs.findIndex((f) => f.p === p && (f.s || 0) === s);
  if (i >= 0) favs.splice(i, 1); else favs.push(s ? { p, s } : { p });
  cambiado("favs"); pintarReproductor(); repintarFilas();
}

// ---------- Compartir un tema con un enlace ----------
function enlaceDe(p, s) { return location.origin + location.pathname + "#t=" + encodeURI(p) + (s ? "&s=" + s : ""); }
async function compartir() {
  if (!actual || actual.local) return;
  const s = actual.info && actual.info.songs > 1 ? actual.song : 0;
  const t = actual.info && actual.info.textos || [];
  // Una canción tuya viaja entera dentro del enlace (quien lo abra la tendrá en su Componer).
  const mia = esMia(actual.p) && cancionDe(actual.p);
  const url = mia ? await enlaceCancion(mia, location.origin + location.pathname) : enlaceDe(actual.p, s), titulo = (t[0] || tituloDe(actual.p)) + " — " + (t[1] || autorDe(actual.p));
  if (navigator.share) { try { await navigator.share({ title: titulo, text: titulo + (mia ? " (hecha con Componer)" : esCpc(actual.p) ? " (música de Amstrad CPC)" : " (música de Commodore 64)"), url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); avisar("Enlace copiado: " + url); } catch (e) { prompt("Copia este enlace:", url); }
}
function abrirCompartido() {
  const m = /[#&]t=([^&]+)(?:&s=(\d+))?/.exec(location.hash); if (!m) return;
  if (enComponer()) { salirComponer(); estadoMaquina(); }   // un enlace a un tema lleva al reproductor
  const p = decodeURI(m[1]);
  if (esCpc(p)) {
    if (!cpcCat) { cargarCpc(); return; }
    if (!cpcPor.has(p)) return;
    if (maquina !== "cpc") { maquina = "cpc"; guardar("maquina", "cpc"); estadoMaquina(); }
  } else if (!porRuta.has(p)) return;
  compartido = m[2] ? { p, s: +m[2] } : { p };
  history.replaceState(null, "", location.pathname);
  vista = "buscar"; $("q").value = ""; pintar();
}
addEventListener("hashchange", () => abrirCompartido());

// ---------- Exportar a WAV ----------
let exportando = false;
async function exportarWav() {
  if (!actual || actual.local || exportando) return;
  exportando = true;
  const p = actual.p, song = actual.song, seg = Math.ceil(durActual), t = actual.info && actual.info.textos || [];
  const nombre = ((t[1] || autorDe(p)) + " - " + (t[0] || tituloDe(p)) + (actual.info && actual.info.songs > 1 ? " (tema " + song + ")" : "")).replace(/[\\/:*?"<>|]+/g, " ") + ".wav";
  const w = new Worker(esMia(p) ? "worker-cancion.js" : esCpc(p) ? "worker-cpc.js" : "worker.js", { type: "module" });
  avisar("Preparando el WAV… 0 %");
  try {
    const bytes = await bytesDe(p);
    const buf = await new Promise((ok, mal) => {
      w.onmessage = ({ data: m }) => {
        if (m.t === "progreso") { $("aviso").hidden = false; $("aviso").textContent = "Preparando el WAV… " + Math.round(m.f * 100) + " %"; }
        else if (m.t === "wav") ok(m.buf); else if (m.t === "error") mal(new Error(m.msg));
      };
      w.postMessage(Object.assign({ t: "wav", segundos: seg }, mensajeCarga(p, bytes, song - 1, 0, 44100)));
    });
    descargar(new Blob([buf], { type: "audio/wav" }), nombre);
    avisar("WAV listo: " + nombre + " (" + (buf.byteLength / 1048576).toFixed(1) + " MB)");
  } catch (e) { avisar("No se ha podido crear el WAV (" + (e.message || e) + ")."); }
  w.terminate(); exportando = false;
}

// ---------- Almacenamiento ----------
async function pintarEspacio() {
  let n = 0, bytes = 0;
  try {
    const c = await caches.open("sid-temas"), ks = await c.keys(); n = ks.length;
    for (const k of ks) { const r = await c.match(k); if (r) bytes += (await r.arrayBuffer()).byteLength; }
  } catch (e) {}
  let perm = false; try { perm = navigator.storage && await navigator.storage.persisted(); } catch (e) {}
  $("espacio").textContent = n.toLocaleString("es-ES") + (n === 1 ? " canción guardada" : " canciones guardadas") + " (" + (bytes / 1048576).toFixed(1) + " MB)."
    + (perm ? " El navegador las conserva aunque le falte espacio." : " Si el navegador se queda sin espacio, podría borrarlas; se vuelven a descargar al escucharlas.");
}
async function guardarTodos(items, boton) {
  const lista = items.filter((it) => !it.p.startsWith("local:"));
  let hechos = 0, fallos = 0, i = 0;
  const etiqueta = boton.textContent; boton.disabled = true;
  const trabajar = async () => {
    while (i < lista.length) {
      const it = lista[i++];
      try { const b = await bytesDe(it.p); if (!cabeceras.has(it.p)) cabeceras.set(it.p, leerCabecera(b) || {}); } catch (e) { fallos++; }
      hechos++; boton.textContent = "Guardando " + hechos + " de " + lista.length + "…";
    }
  };
  await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);
  boton.textContent = fallos ? "Guardados " + (hechos - fallos) + " (" + fallos + " sin conexión)" : "✓ Guardados para escuchar sin conexión";
  setTimeout(() => { boton.textContent = etiqueta; boton.disabled = false; }, 6000);
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist().catch(() => {}); }).catch(() => {});

// ---------- Sincronización con Firebase (opcional) ----------
// Usa la misma configuración y la misma sesión que Marasmo si están en este
// navegador; si no, se puede pegar la configuración en ajustes.
const FIREBASE = null;   // configuración fija para quien no tenga Marasmo (se puede rellenar)
const sync = (() => {
  const VER = "10.12.2", BASE = "https://www.gstatic.com/firebasejs/" + VER + "/";
  let fb = null, uid = null, email = "", estado = "off", msg = "", quitar = null, quitarMias = null, t = null, remoto = {};
  const config = () => { try { return JSON.parse(localStorage.getItem("sid:fbconfig") || "null") || FIREBASE || JSON.parse(localStorage.getItem("marasmo:fbconfig") || "null"); } catch (e) { return null; } };
  const origen = () => localStorage.getItem("sid:fbconfig") ? "pegada" : FIREBASE ? "fija" : localStorage.getItem("marasmo:fbconfig") ? "marasmo" : "";
  function poner(e, m) { estado = e; msg = m || ""; pintarSync(); }
  async function cargar() {
    if (fb) return fb;
    const cfg = config(); if (!cfg) throw new Error("Falta la configuración de Firebase.");
    const m = await Promise.all([import(BASE + "firebase-app.js"), import(BASE + "firebase-auth.js"), import(BASE + "firebase-firestore.js")]);
    const app = m[0].initializeApp(cfg);
    fb = { Au: m[1], F: m[2], auth: m[1].getAuth(app), db: m[2].getFirestore(app) };
    return fb;
  }
  function ref() { return fb.F.doc(fb.db, "users", uid, "sid", "datos"); }
  async function arrancar() {
    if (!config()) return poner("off");
    poner("conectando");
    try { await cargar(); } catch (e) { return poner("error", "No se ha podido cargar Firebase: " + (e.message || e)); }
    fb.Au.onAuthStateChanged(fb.auth, (u) => {
      if (quitar) { quitar(); quitar = null; }
      if (quitarMias) { quitarMias(); quitarMias = null; }
      uid = u ? u.uid : null; email = u ? (u.email || "") : "";
      if (!u) return poner("fuera");
      // Tus canciones de Componer: se traen las que sean más nuevas en otro dispositivo
      // (las sube Componer al guardarlas).
      quitarMias = fb.F.onSnapshot(fb.F.doc(fb.db, "users", uid, "sid", "canciones"), (snap) => {
        const rem = snap.exists() ? snap.data() : {}, loc = todasCanciones(); let cambia = false;
        for (const [id, r] of Object.entries(rem)) {
          const l = loc[id];
          if (r.borrada) { if (l && (l.cambiada || 0) <= r.ts) { delete loc[id]; cambia = true; } continue; }
          if (!l || (l.cambiada || 0) < r.ts) { try { loc[id] = JSON.parse(r.d); cambia = true; } catch (e) {} }
        }
        if (cambia) { try { guardarCanciones(loc); } catch (e) {} miasCache = null; if (vista === "listas" || vista === "buscar") repintarFilas(); }
      }, () => {});
      poner("conectando");
      quitar = fb.F.onSnapshot(ref(), (snap) => {
        remoto = snap.exists() ? snap.data() : {};
        let traer = false, subir = false;
        for (const k of ["favs", "listas", "historial"]) {
          const r = remoto[k];
          if (r && r.ts > (marcas[k] || 0)) {
            if (k === "favs") favs = r.d || []; else if (k === "listas") listas = r.d || []; else historial = r.d || [];
            marcas[k] = r.ts; guardar(k, r.d || []); traer = true;
          } else if (!r || (marcas[k] || 0) > r.ts) subir = true;
        }
        if (traer) { guardar("marcas", marcas); pintar(); pintarReproductor(); }
        if (subir) api.subir();
        poner("ok");
      }, (e) => poner("error", e.code === "permission-denied" ? "Firestore ha rechazado el acceso: revisa las reglas de seguridad." : (e.message || e)));
    });
  }
  const api = {
    arrancar,
    subir() {
      if (!uid || !fb) return;
      clearTimeout(t);
      t = setTimeout(async () => {
        const datos = {};
        for (const k of ["favs", "listas", "historial"]) {
          // Lo que nunca se ha tocado en este dispositivo sube con fecha 0, para no pisar lo de otro.
          if (!remoto[k] || (marcas[k] || 0) > remoto[k].ts) datos[k] = { ts: marcas[k] || 0, d: limpio({ favs, listas, historial }[k]) };
        }
        if (!Object.keys(datos).length) return;
        try { await fb.F.setDoc(ref(), datos, { merge: true }); } catch (e) { poner("error", e.message || String(e)); }
      }, 1200);
    },
    async entrarGoogle() { try { await cargar(); await fb.Au.signInWithPopup(fb.auth, new fb.Au.GoogleAuthProvider()); } catch (e) { poner("fuera", amable(e)); } },
    async entrarCorreo(c, p, crear) {
      try { await cargar(); await (crear ? fb.Au.createUserWithEmailAndPassword : fb.Au.signInWithEmailAndPassword)(fb.auth, c, p); } catch (e) { poner("fuera", amable(e)); }
    },
    async salir() { try { await fb.Au.signOut(fb.auth); } catch (e) {} },
    guardarConfig(txt) {
      const mm = /\{[\s\S]*\}/.exec(txt || ""); if (!mm) throw new Error("Copia el bloque que empieza por { y termina en }.");
      const c = JSON.parse(mm[0].replace(/(^|\s)\/\/.*$/gm, "$1").replace(/'/g, '"').replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":').replace(/,\s*}/g, "}"));
      if (!c.apiKey || !c.projectId || !c.appId) throw new Error("Faltan datos (apiKey, projectId o appId).");
      localStorage.setItem("sid:fbconfig", JSON.stringify(c)); fb = null; arrancar();
    },
    estado: () => ({ estado, msg, email, origen: origen() })
  };
  function amable(e) {
    const c = e && (e.code || "");
    return ({ "auth/invalid-credential": "Correo o contraseña incorrectos.", "auth/wrong-password": "Correo o contraseña incorrectos.",
      "auth/user-not-found": "No hay ninguna cuenta con ese correo.", "auth/email-already-in-use": "Ese correo ya tiene cuenta: usa «Entrar».",
      "auth/weak-password": "La contraseña es demasiado corta (mínimo 6 caracteres).", "auth/popup-blocked": "El navegador ha bloqueado la ventana de Google: usa correo y contraseña.",
      "auth/popup-closed-by-user": "Has cerrado la ventana de Google antes de terminar.", "auth/unauthorized-domain": "Falta autorizar este dominio en Firebase (Authentication › Settings › Authorized domains).",
      "auth/network-request-failed": "Sin conexión." })[c] || (e && e.message) || "Error desconocido";
  }
  return api;
})();
function pintarSync() {
  const s = sync.estado(), el = $("sync");
  if (s.estado === "off") {
    el.innerHTML = `<p>Para llevar tus favoritos, listas e historial a otros dispositivos, pega la configuración web de tu proyecto de Firebase (Configuración del proyecto › Tus apps). Si usas Marasmo en este navegador, se coge sola.</p>
      <textarea id="sync-config" placeholder="const firebaseConfig = { apiKey: ... }"></textarea>
      <div class="fila"><button class="mini" id="sync-guardar" type="button">Guardar configuración</button></div><p id="sync-msg"></p>`;
    $("sync-guardar").onclick = () => { try { sync.guardarConfig($("sync-config").value); } catch (e) { $("sync-msg").textContent = e.message; } };
    return;
  }
  const deMarasmo = s.origen === "marasmo" ? " Usa la configuración de Marasmo de este navegador." : "";
  if (s.estado === "fuera") {
    el.innerHTML = `<p>Entra con la misma cuenta en todos tus dispositivos.${deMarasmo}</p>
      <div class="fila"><button class="mini" id="sync-google" type="button">Entrar con Google</button></div>
      <div class="fila"><input type="email" id="sync-correo" placeholder="Correo" autocomplete="email"><input type="password" id="sync-clave" placeholder="Contraseña" autocomplete="current-password"></div>
      <div class="fila"><button class="mini" id="sync-entrar" type="button">Entrar</button><button class="mini" id="sync-crear" type="button">Crear cuenta</button></div>
      <p>${esc(s.msg)}</p>`;
    $("sync-google").onclick = () => sync.entrarGoogle();
    $("sync-entrar").onclick = () => sync.entrarCorreo($("sync-correo").value, $("sync-clave").value, false);
    $("sync-crear").onclick = () => sync.entrarCorreo($("sync-correo").value, $("sync-clave").value, true);
    return;
  }
  el.innerHTML = `<p>${s.estado === "ok" ? "✓ Sincronizado" : s.estado === "error" ? "⚠ " + esc(s.msg) : "Conectando…"}${s.email ? " · " + esc(s.email) : ""}.${deMarasmo}</p>
    ${s.email ? `<div class="fila"><button class="mini" id="sync-salir" type="button">Cerrar sesión</button></div><p>Cerrar sesión aquí también la cierra en Marasmo en este navegador.</p>` : ""}`;
  if ($("sync-salir")) $("sync-salir").onclick = () => sync.salir();
}

// ---------- Eventos ----------
let arrastrando = false;
$("vistas").onclick = (e) => { const b = e.target.closest("button[data-v]"); if (!b) return; vista = b.dataset.v; guardar("vista", vista); if (vista === "listas" && b.classList.contains("on")) listaAbierta = null; pintar(); $("rollo").scrollTop = 0; if (vista === "buscar") $("q").focus(); };
$("modos").onclick = (e) => { const b = e.target.closest("button[data-m]"); if (!b) return; modo = b.dataset.m; guardar("modo", modo); pintar(); $("q").focus(); };
let tq; $("q").oninput = () => { compartido = null; clearTimeout(tq); tq = setTimeout(pintar, 120); };
const irA = (c) => { if (c.startsWith("cpc/")) carpetaCpc = c; else carpeta = c; };
$("ruta").onclick = (e) => { const b = e.target.closest("[data-c]"); if (b) { irA(b.dataset.c); pintar(); } };
$("lista").onclick = (e) => {
  if (e.target.closest("[data-abrir]")) return $("archivo").click();
  if (e.target.closest("[data-musico]")) return;   // lo abre el manejador general
  const d = e.target.closest(".dir");
  if (d && d.dataset.listaid) { listaAbierta = d.dataset.listaid; pintar(); $("rollo").scrollTop = 0; return; }
  if (d) { irA(d.dataset.c); pintar(); $("rollo").scrollTop = 0; return; }
  const gb = e.target.closest("[data-grab]"); if (gb) return abrirGrabacion(cpcPor.get(ultimaLista[+gb.dataset.grab].p));
  const f = e.target.closest("[data-fav]"); if (f) { const it = ultimaLista[+f.dataset.fav]; alternarFav(it.p, it.s); return; }
  const ed = e.target.closest("[data-editar]"); if (ed) return editarCancion(ultimaLista[+ed.dataset.editar].p);
  const ls = e.target.closest("[data-lista]"); if (ls) { abrirDialogoLista(ultimaLista[+ls.dataset.lista]); return; }
  const q = e.target.closest("[data-quitar]");
  if (q) { const l = listaPorId(listaAbierta); if (l) { l.items.splice(+q.dataset.quitar, 1); guardarLista(l.id); pintar(); } return; }
  if (e.target.closest(".asa")) return;
  const t = e.target.closest("[data-i]"); if (!t) return;
  const i = +t.dataset.i, it = ultimaLista[i];
  if (esGrab(it.p)) return abrirGrabacion(cpcPor.get(it.p));
  if (actual && actual.p === it.p && (!it.s || it.s === actual.song)) return alternar();
  reproducirDe(ultimaLista, i);
};
activarArrastre();
$("cabecera").onclick = async (e) => {
  const j = e.target.closest("[data-p]"); if (j) { const i = ultimaLista.findIndex((x) => x.p === j.dataset.p); return reproducirDe(ultimaLista, Math.max(0, i)); }
  const b = e.target.closest("[data-accion]"); if (!b) return;
  const a = b.dataset.accion, l = listaAbierta && listaPorId(listaAbierta);
  if (a === "tocar-todo" || a === "tocar-lista") { if (ultimaLista.length) reproducirDe(ultimaLista, 0); }
  if (a === "abrir-componer") return entrarComponer();
  else if (a === "mezclar-lista") { const m = ultimaLista.slice().sort(() => Math.random() - 0.5); if (m.length) reproducirDe(m, 0); }
  else if (a === "guardar-todo") guardarTodos(ultimaLista, b);
  else if (a === "volver-listas") { listaAbierta = null; pintar(); }
  else if (a === "nueva-lista") { const n = prompt("Nombre de la lista:"); if (n && n.trim()) { const nl = { id: nuevoId(), nombre: n.trim(), items: [] }; listas.push(nl); cambiado("listas"); listaAbierta = nl.id; pintar(); } }
  else if (a === "importar-m3u") $("archivo-m3u").click();
  else if (a === "exportar-m3u" && l) exportarM3u(l);
  else if (a === "renombrar-lista" && l) { const n = prompt("Nuevo nombre:", l.nombre); if (n && n.trim()) { l.nombre = n.trim(); cambiado("listas"); pintar(); } }
  else if (a === "borrar-lista" && l && confirm("¿Borrar la lista «" + l.nombre + "»?")) { listas = listas.filter((x) => x.id !== l.id); cambiado("listas"); listaAbierta = null; pintar(); }
  else if (a === "vaciar-historial" && confirm("¿Vaciar el historial?")) { historial = []; cambiado("historial"); pintar(); }
};
const abrirMusico = (dir) => { vista = "explorar"; carpeta = dir; $("dlg-ficha").open && $("dlg-ficha").close(); pintar(); $("rollo").scrollTop = 0; };
document.addEventListener("click", (e) => { const m = e.target.closest("[data-musico]"); if (m) { e.preventDefault(); abrirMusico(m.dataset.musico); } });
document.addEventListener("click", (e) => {
  const m = e.target.closest("[data-cpc-musico]"); if (!m) return;
  e.preventDefault(); if (maquina !== "cpc") cambiarMaquina("cpc");
  vista = "explorar"; carpetaCpc = "cpc/m/" + encodeURIComponent(m.dataset.cpcMusico) + "/";
  if ($("dlg-ficha").open) $("dlg-ficha").close();
  pintar(); $("rollo").scrollTop = 0;
});
// ---------- Pestañas: C64, CPC y Componer ----------
// Componer vive en su propia página (componer.html) y aquí se muestra dentro de un marco,
// que se carga la primera vez que se abre la pestaña y luego se conserva.
function enComponer() { return document.body.classList.contains("componer"); }
function altoCabecera() { document.body.style.setProperty("--alto-cab", Math.ceil(document.querySelector("header").getBoundingClientRect().bottom) + "px"); }
function entrarComponer(hash, abrirId) {
  if (reproduciendo) alternar();   // lo que sonaba en el reproductor se pausa
  let marco = $("componer-marco");
  const src = "componer.html?dentro=1" + (abrirId ? "&abrir=" + encodeURIComponent(abrirId) : "") + (hash || "");
  if (!marco) {
    marco = document.createElement("iframe");
    marco.id = "componer-marco"; marco.title = "Componer"; marco.allow = "midi; clipboard-write";
    marco.src = src;
    document.body.append(marco);
  } else if (hash) marco.src = src;
  else if (abrirId) marco.contentWindow.postMessage({ t: "abrir", id: abrirId }, location.origin);
  document.body.classList.add("componer");
  altoCabecera(); guardar("pestana", "componer"); estadoMaquina();
  marco.focus();
}
function salirComponer() {
  if (!enComponer()) return;
  document.body.classList.remove("componer");
  const marco = $("componer-marco");
  if (marco) marco.contentWindow.postMessage({ t: "parar" }, location.origin);
  guardar("pestana", "reproductor");
}
document.querySelectorAll("#pestanas button").forEach((b) => (b.onclick = () => {
  const p = b.dataset.p;
  if (p === "componer") return entrarComponer();
  salirComponer();
  if (p !== maquina) cambiarMaquina(p); else estadoMaquina();
}));
addEventListener("resize", () => { if (enComponer()) altoCabecera(); });
// Los enlaces a canciones de Componer (#c=…) se abren en su pestaña.
function abrirCancionCompartida() {
  if (!location.hash.startsWith("#c=")) return false;
  const h = location.hash; history.replaceState(null, "", location.pathname + location.search);
  entrarComponer(h); return true;
}
addEventListener("hashchange", abrirCancionCompartida);
// «✎ Editar» en una canción tuya: la abre en la pestaña Componer.
function editarCancion(p) { entrarComponer(null, String(p).slice(4)); }
// «Escuchar en el reproductor» desde Componer: Mis listas → Mis canciones, y suena.
function escucharMia(id) {
  salirComponer(); miasCache = null;
  vista = "listas"; guardar("vista", vista); listaAbierta = "mias";
  estadoMaquina(); pintar(); $("rollo").scrollTop = 0;
  const items = miasLista(), i = items.findIndex((x) => x.p === "mis:" + id);
  if (items.length) reproducirDe(items, Math.max(0, i));
}
addEventListener("message", (e) => {
  if (e.origin !== location.origin || !e.data) return;
  if (e.data.t === "escuchar" && e.data.id) escucharMia(e.data.id);
});
function abrirMiaDelEnlace() {
  const m = /[#&]mia=([^&]+)/.exec(location.hash); if (!m) return false;
  history.replaceState(null, "", location.pathname + location.search);
  escucharMia(decodeURIComponent(m[1])); return true;
}
addEventListener("hashchange", abrirMiaDelEnlace);
$("fuentes").onclick = () => { pintarFuentes(); $("dlg-fuentes").showModal(); };
$("r-play").onclick = alternar;
const abrirFicha = () => { if (!ajustes.ficha || matchMedia("(min-width: 1000px)").matches) return; const c = $("dlg-cuerpo"); c.dataset.grab = ""; c.innerHTML = c.dataset.pendiente || ""; c.dataset.html = c.innerHTML; $("dlg-ficha").showModal(); };
$("r-portada").onclick = abrirFicha;
document.querySelector("#reproductor .r-fila .txt").onclick = abrirFicha;
$("r-sig").onclick = () => siguiente();
$("r-ant").onclick = anterior;
$("r-sub").onchange = (e) => cambiarSubtema(+e.target.value);
$("r-fav").onclick = () => { if (actual) alternarFav(actual.p, actual.info && actual.info.songs > 1 ? actual.song : 0); };
$("r-barra").oninput = () => { arrastrando = true; $("r-pos").textContent = mmss($("r-barra").value / 1000 * durActual); };
$("r-barra").onchange = () => { arrastrando = false; saltar($("r-barra").value / 1000 * durActual); };
$("rayos-b").onclick = () => {
  const r = $("rayos"); r.hidden = !r.hidden; $("rayos-b").classList.toggle("on", !r.hidden);
  if (!r.hidden) { tRayos = 0; r.innerHTML = reproduciendo ? "<p>Escuchando…</p>" : "<p>Dale a ▶: la explicación aparece mientras suena el tema.</p>"; }
};
$("r-editar").onclick = () => { if (actual && esMia(actual.p)) editarCancion(actual.p); };
$("r-voces").onclick = () => { $("voces").hidden = !$("voces").hidden; $("r-voces").classList.toggle("on", !$("voces").hidden); pintarFicha(); };
document.querySelectorAll(".voz button").forEach((b) => b.onclick = () => {
  const v = +b.parentNode.dataset.v; silencios[v] = !silencios[v];
  aplicarAlMomento();
});
$("r-lista").onclick = () => { if (actual) abrirDialogoLista({ p: actual.p, s: actual.info && actual.info.songs > 1 ? actual.song : undefined }); };
$("r-compartir").onclick = compartir;
$("r-wav").onclick = exportarWav;
$("r-sueno").onclick = () => { $("sueno-estado").textContent = sueno.hasta ? "Se apagará en " + mmss((sueno.hasta - Date.now()) / 1000) + "." : sueno.alAcabar ? "Se apagará al acabar este tema." : ""; $("dlg-sueno").showModal(); };
$("sueno-opciones").onclick = (e) => { const b = e.target.closest("[data-min]"); if (!b) return; ponerSueno(b.dataset.min === "fin" ? "fin" : +b.dataset.min); $("dlg-sueno").close(); };
$("dlg-sueno").onclose = () => { if ($("dlg-sueno").returnValue === "quitar") quitarSueno(); $("dlg-sueno").returnValue = ""; };
$("dlg-lista-listas").onchange = (e) => { const c = e.target.closest("[data-id]"); if (c) { alternarEnLista(c.dataset.id, c.checked); pintarDialogoLista(); if (vista === "listas") pintar(); } };
$("dlg-lista-crear").onclick = () => {
  const n = $("dlg-lista-nueva").value.trim(); if (!n || !paraLista) return;
  listas.push({ id: nuevoId(), nombre: n, items: [limpio(paraLista)] }); cambiado("listas");
  $("dlg-lista-nueva").value = ""; pintarDialogoLista(); if (vista === "listas") pintar();
};
$("archivo-m3u").onchange = async (e) => { const f = e.target.files[0]; if (f) importarM3u(await f.text(), f.name); e.target.value = ""; };
$("azar").onclick = alAzar;
$("radio").onclick = () => {
  const f = radioFiltro;
  $("radio-musico").value = f.musico || ""; $("radio-decada").value = f.decada || ""; $("radio-editora").value = f.editora || "";
  $("radio-originales").checked = !!f.originales; $("radio-sindemos").checked = !!f.sindemos;
  $("dlg-radio").showModal();
};
$("dlg-radio").onclose = () => {
  if ($("dlg-radio").returnValue !== "empezar") return;
  $("dlg-radio").returnValue = "";
  if (maquina === "cpc" ? !cpcCat : !paths.length) return avisar("El catálogo aún no está disponible.");
  empezarRadio({ musico: $("radio-musico").value.trim(), decada: $("radio-decada").value, editora: $("radio-editora").value.trim(), originales: $("radio-originales").checked, sindemos: $("radio-sindemos").checked });
};
$("radio-parar").onclick = () => { radio = null; pintarReproductor(); };
$("abrir").onclick = () => $("archivo").click();
$("archivo").onchange = async (e) => {
  const fs = [...e.target.files]; if (!fs.length) return;
  for (const f of fs) locales.set(f.name, new Uint8Array(await f.arrayBuffer()));
  vista = "locales"; pintar();
  reproducirDe(ultimaLista, ultimaLista.findIndex((it) => it.p === "local:" + fs[0].name));
  e.target.value = "";
};
$("ajustes").onclick = () => { pintarSync(); pintarEspacio(); $("panel").showModal(); };
$("motor").value = ajustes.motor; $("modelo").value = ajustes.modelo; $("conFicha").checked = ajustes.ficha;
$("conSubtemas").checked = ajustes.subtemas; $("corto").value = String(ajustes.corto); $("curva").value = ajustes.curva;
$("curva").disabled = ajustes.motor !== "residfp";
$("conFicha").onchange = (e) => { e.stopPropagation(); ajustes.ficha = $("conFicha").checked; guardar("ajustes", ajustes); pintarFicha(); pintar(); };
$("conSubtemas").onchange = (e) => { e.stopPropagation(); ajustes.subtemas = $("conSubtemas").checked; guardar("ajustes", ajustes); };
$("corto").onchange = (e) => { e.stopPropagation(); ajustes.corto = +$("corto").value; guardar("ajustes", ajustes); };
const aplicarCurva = () => { ajustes.curva = +$("curva").value; guardar("ajustes", ajustes); aplicarAlMomento(); };
$("curva").onchange = (e) => { e.stopPropagation(); aplicarCurva(); };
$("curva").oninput = (e) => e.stopPropagation();
$("curva-normal").onclick = () => { $("curva").value = 0.5; aplicarCurva(); };
$("modelo").onchange = $("motor").onchange = (e) => {
  e.stopPropagation();
  ajustes.motor = $("motor").value; ajustes.modelo = $("modelo").value; guardar("ajustes", ajustes);
  $("curva").disabled = ajustes.motor !== "residfp";
  if (actual && actual.info) tocar(actual.p, actual.song, posicion(), { fijo: actual.fijo });
};
$("borrar-temas").onclick = async () => {
  if (!confirm("¿Borrar las canciones guardadas del reproductor? Se volverán a descargar al escucharlas.")) return;
  try { await caches.delete("sid-temas"); } catch (e) {}
  pintarEspacio();
};
$("lento").onclick = () => { $("motor").value = "sidlite"; $("motor").onchange({ stopPropagation() {} }); };
document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, select, textarea") || enComponer()) return;
  if (e.code === "Space") { e.preventDefault(); alternar(); }
});

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
if (maquina === "cpc") { cargarCpc(); portadaCpc({ titulo: "" }); }
estadoMaquina(); pintar(); tic(); sync.arrancar();
if (!abrirCancionCompartida() && !abrirMiaDelEnlace() && leer("pestana", "") === "componer" && !/[#&]t=/.test(location.hash)) entrarComponer();
cargarCatalogo().then(cargarStil).then(cargarIndice);
