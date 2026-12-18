// Reproductor SID: catálogo de la HVSC, búsqueda, favoritos y reproducción.
const HVSC = "https://www.hvsc.c64.org/download/C64Music";
const CATALOGO = HVSC + "/DOCUMENTS/Songlengths.md5";
const STIL = HVSC + "/DOCUMENTS/STIL.txt";   // quién compuso el original de cada versión
const RATE = 44100, BLOQUE = 22050, ADELANTO = 3, DURACION_DEF = 180, MAX_RES = 300;

const $ = (id) => document.getElementById(id);
const leer = (k, d) => { try { const v = JSON.parse(localStorage.getItem("sid:" + k)); return v == null ? d : v; } catch (e) { return d; } };
const guardar = (k, v) => { try { localStorage.setItem("sid:" + k, JSON.stringify(v)); } catch (e) {} };
const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

// ---------- Catálogo ----------
let paths = [], lens = [], claves = [], porRuta = new Map(), porMd5 = new Map();
const ajustes = Object.assign({ motor: "residfp", modelo: "auto", ficha: true }, leer("ajustes", {}));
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
  clavesBase = null;
  if (stil.size) unirStil();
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
  if (vista !== "favoritos") pintar();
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
  let cache = null; try { cache = await caches.open("sid-hvsc"); } catch (e) {}
  const guardada = cache && await cache.match(STIL);
  if (guardada) {
    procesarStil(await guardada.text());
    if (Date.now() - (+guardada.headers.get("x-guardado") || 0) < 7 * 864e5) return;
  }
  try {
    const r = await fetch(STIL, { cache: "no-cache" });
    if (!r.ok) return;
    const txt = decodificar(await r.arrayBuffer());
    if (cache) await cache.put(STIL, new Response(txt, { headers: { "x-guardado": String(Date.now()) } }));
    procesarStil(txt);
  } catch (e) {}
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

// ---------- Cabecera de cada SID: título, autor y «released» (año y editora) ----------
const cabeceras = new Map();
const latin = new TextDecoder("windows-1252");
function cadena(b, o) { let s = latin.decode(b.subarray(o, o + 32)); const k = s.indexOf("\0"); return (k < 0 ? s : s.slice(0, k)).trim(); }
function leerCabecera(b) {
  if (!b || b.length < 0x76) return null;
  return { titulo: cadena(b, 0x16), autor: cadena(b, 0x36), publicado: cadena(b, 0x56) };
}
function anyoDe(p) {
  const c = cabeceras.get(p); if (!c) return 0;
  const m = /^((?:19|20)\d)(\d|\?)/.exec(c.publicado); if (!m) return 0;
  return +(m[1] + (m[2] === "?" ? "5" : m[2]));   // «198?» cuenta como mitad de década
}
function pubDe(p) { const c = cabeceras.get(p); return c && c.publicado && !/^<\?>$/.test(c.publicado) ? c.publicado : ""; }
const REMIX = /(^|[^a-z])(re-?mix|rmx|remake|cover|tribute|medley|arrangement|bootleg|mash-?up)([^a-z]|$)/i;
function tipoDe(p) {
  if (REMIX.test(tituloDe(p)) || REMIX.test((cabeceras.get(p) || {}).titulo || "")) return "remix";
  const vs = stil.get(p);
  if (vs && vs.some((v) => v.a && v.s === 0) || (vs && subtemas(p) <= 1 && vs.some((v) => v.a))) return "version";
  return "original";
}
let pendientes = new Set(), activos = 0, repintarT = null;
function pedirCabeceras(items) {
  for (const it of items) if (!it.p.startsWith("local:") && !cabeceras.has(it.p)) pendientes.add(it.p);
  while (activos < 6 && pendientes.size) {
    const p = pendientes.values().next().value; pendientes.delete(p); activos++;
    bytesDe(p).then((b) => { cabeceras.set(p, leerCabecera(b) || {}); }, () => { cabeceras.set(p, {}); })
      .finally(() => {
        activos--; pedirCabeceras([]);
        clearTimeout(repintarT); repintarT = setTimeout(() => { if (!activos) repintarFilas(); }, 150);
      });
  }
}

// ---------- Ficha del juego: carátula, año y compañía ----------
// Los datos del propio SID (título, autor, año y editora) siempre; la carátula y
// el enlace se buscan en Wikipedia y Wikidata, si la ficha está activada.
const WP = "https://en.wikipedia.org/w/api.php", WD = "https://www.wikidata.org/w/api.php";
let fichas = leer("fichas2", {}), fichaDe = null, fichaPedida = null;
try { localStorage.removeItem("sid:fichas"); } catch (e) {}
// Carátulas y pantallas de título de la versión de C64, de libretro-thumbnails
// (GitHub). portadas.json es el índice de nombres; tools/indice-portadas.py lo crea.
const LIBRETRO = "https://raw.githubusercontent.com/libretro-thumbnails/Commodore_-_64/master/";
let portadas = null, portadasP = null;
function cargarPortadas() {
  if (!portadasP) portadasP = fetch("portadas.json").then((r) => r.json()).then((j) => { portadas = j.juegos; pintarFicha(); }).catch(() => { portadasP = null; });
  return portadasP;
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
const sinParentesis = (s) => s.replace(/\s*\([^)]*\)\s*/g, " ").trim();
const ROMANOS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6" };
const claveJuego = (s) => norm(s).replace(/&/g, " and ").trim().replace(/^the\s+|,\s*the$/g, "").replace(/[^a-z0-9]+/g, " ").trim()
  .split(" ").map((w) => ROMANOS[w] || w).join(" ");
function tituloJuego(p, cab) {
  let t = (cab && cab.titulo) || tituloDe(p);
  t = t.replace(/\s*[-–:]\s*(title|intro|ingame|in-game|highscore|hi-score|game over|loader|end|music|tune|theme|level).*$/i, "");
  return sinParentesis(t.replace(/\s+(part|pt\.?)\s*\d+$/i, "")).trim();
}
async function api(url, params) {
  const q = new URLSearchParams(Object.assign({ format: "json", origin: "*", formatversion: "2" }, params));
  const r = await fetch(url + "?" + q); if (!r.ok) throw new Error(r.status); return r.json();
}
async function buscarJuego(titulo, anyo) {
  const k = claveJuego(titulo); if (!k) return null;
  const j = await api(WP, { action: "query", generator: "search", gsrsearch: titulo + " video game Commodore 64", gsrlimit: "8", gsrnamespace: "0",
    prop: "pageimages|description|pageprops", piprop: "thumbnail", pithumbsize: "480", pilicense: "any", ppprop: "wikibase_item", redirects: "1" });
  const pags = (j.query && j.query.pages || []).filter((pg) => /video ?game|videojuego/i.test(pg.description || ""));
  let mejor = null, nota = -1;
  for (const pg of pags) {
    const kb = claveJuego(sinParentesis(pg.title));
    let n = kb === k ? 10 : (kb.startsWith(k + " ") || k.startsWith(kb + " ")) ? 4 : -1;
    if (n < 0) continue;
    const a = +(/\b(19[789]\d|20\d\d)\b/.exec(pg.description || "") || [])[1];
    if (anyo && a) n += Math.abs(a - anyo) <= 1 ? 3 : -3;
    if (pg.thumbnail) n += 1;
    n -= (pg.index || 0) * 0.1;
    if (n > nota) { nota = n; mejor = pg; }
  }
  if (!mejor) return null;
  const f = { titulo: mejor.title, url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(mejor.title.replace(/ /g, "_")),
    img: mejor.thumbnail ? mejor.thumbnail.source : "", desc: mejor.description || "" };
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
function pintarFicha() {
  const ancho = matchMedia("(min-width: 1000px)").matches;
  const hay = !!actual && ajustes.ficha;
  document.body.classList.toggle("con-ficha", hay && ancho);
  $("ficha").hidden = !(hay && ancho);
  $("r-portada").hidden = true;
  if (!hay) return;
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
  const html = `
    ${img ? `<figure class="portada"><img src="${esc(img)}" alt="${esc(pie)}" data-otra="${esc(po.caja && po.titulo ? po.titulo : "")}" onerror="if(this.dataset.otra){this.src=this.dataset.otra;this.dataset.otra='';this.nextElementSibling.textContent='Pantalla de título en el C64'}else{this.parentNode.classList.add('vacia');this.remove()}"><figcaption>${esc(pie)}</figcaption></figure>` : `<div class="portada vacia">▚</div>`}
    ${po && po.caja && po.titulo ? `<img class="pantalla" src="${esc(po.titulo)}" alt="Pantalla de título en el C64" onerror="this.remove()">` : ""}
    <h3>${esc(f ? sinParentesis(f.titulo) : po ? po.nombre : tituloJuego(p, cab))}</h3>
    ${f && f.desc ? `<p class="desc">${esc(f.desc)}</p>` : ""}
    <dl>
      ${fila("Año", f && f.anyo || (anyoDe(p) ? String(anyoDe(p)) : ""))}
      ${fila("Editora", f && f.editora)}
      ${fila("Desarrollo", f && f.desarrollo)}
      ${fila("En el SID", pub)}
      ${fila("Música", t[1] || cab.autor || autorDe(p))}
      ${fila("Versión de", v && v.a ? v.a + (v.t ? ": «" + v.t.replace(/\s*\(\d+:\d+.*?\)\s*$/, "") + "»" : "") : "")}
    </dl>
    ${com ? `<p class="nota">${esc(com)}</p>` : ""}
    <p class="fuente">${f ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">Ver en Wikipedia ↗</a>` : demo ? "Tema de una demo." : fd.error ? "No se ha podido consultar Wikipedia." : fd.cargando ? "Buscando el año y la compañía…" : po ? "" : "No he encontrado este juego."}</p>`;
  if (ancho) document.body.style.setProperty("--alto-rep", $("reproductor").offsetHeight + "px");
  if (ancho) { if ($("ficha").dataset.html !== html) { $("ficha").innerHTML = html; $("ficha").dataset.html = html; } }
  else {
    if (img) { $("r-portada").hidden = false; if ($("r-portada").src !== img) $("r-portada").src = img; }
    if ($("dlg-ficha").open && $("dlg-cuerpo").dataset.html !== html) { $("dlg-cuerpo").innerHTML = html; $("dlg-cuerpo").dataset.html = html; }
    $("dlg-cuerpo").dataset.pendiente = html;
  }
}
matchMedia("(min-width: 1000px)").addEventListener("change", () => pintarFicha());

// ---------- Listas ----------
let vista = leer("vista", "buscar"), modo = leer("modo", "todo"), carpeta = "/", ultimaLista = [];
function fila(p, song, i, c) {
  const v = c || (song ? versionDe(p, song) : versionDe(p, 0) || versionDe(p, 1));
  const n0 = subtemas(p);
  const fav = favs.some((f) => f.p === p && (f.s || 0) === (song || 0));
  const n = song ? null : subtemas(p);
  const d = duracion(p, song || 1);
  const sonando = actual && actual.p === p && (!song || actual.song === song);
  return `<li class="tema${sonando ? " on" : ""}" data-i="${i}">
    <button class="play" data-i="${i}" aria-label="Reproducir">${sonando && reproduciendo ? "❚❚" : "▶"}</button>
    <div class="txt" data-i="${i}"><b>${esc(tituloDe(p))}${song && n0 > 1 ? " · tema " + song : ""}</b><small>${esc(autorDe(p))}${pubDe(p) ? " · " + esc(pubDe(p)) : ""}${n > 1 ? " · " + n + " temas" : ""}${d ? " · " + mmss(d) : ""}${!v && tipoDe(p) === "remix" ? ' · <span class="etq">remix</span>' : ""}</small>${v ? `<small class="ver">${esc(textoVersion(v))}</small>` : ""}</div>
    <button class="estrella${fav ? " si" : ""}" data-fav="${i}" aria-label="Favorito">${fav ? "★" : "☆"}</button></li>`;
}
function pintarLista(items, vacio, secciones) {
  ultimaLista = items;
  const titulo = (i) => (secciones || []).filter((s) => s.at === i).map((s) => `<li class="seccion">${s.texto}</li>`).join("");
  $("lista").innerHTML = items.length ? items.map((it, i) => titulo(i) + fila(it.p, it.s, i, it.c)).join("") : `<li class="vacio">${vacio}</li>`;
}
function pintar() {
  document.querySelectorAll("#vistas button").forEach((b) => b.classList.toggle("on", b.dataset.v === vista));
  $("buscador").hidden = vista !== "buscar";
  document.querySelectorAll("#modos button").forEach((b) => b.classList.toggle("on", b.dataset.m === modo));
  $("ruta").hidden = vista !== "explorar";
  if (vista === "buscar") {
    const q = norm($("q").value.trim());
    if (!paths.length) return pintarLista([], "El catálogo aún no está disponible.");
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
    // Tres grupos: temas originales con la palabra en el título (los más antiguos
    // primero, que suele ser el del juego), versiones y remixes, y el resto.
    const orig = [], vers = [], otros = [];
    for (let i = 0; i < claves.length; i++) {
      if (!pal.every((w) => claves[i].includes(w))) continue;
      const p = paths[i];
      const vs = stil.get(p), v = vs && vs.find((x) => x.a && pal.every((w) => norm(x.t + " " + x.a).includes(w)));
      const enTitulo = pal.every((w) => norm(tituloDe(p) + " " + ((cabeceras.get(p) || {}).titulo || "")).includes(w));
      const tipo = tipoDe(p);
      // Un original que tenga algún subtema versionado (Commando de Hubbard incluye
      // el tema de la recreativa) sigue siendo un original si la palabra está en su título.
      if (enTitulo && tipo === "original") orig.push({ p });
      else if (v) vers.push({ p, s: v.s || undefined, c: v });
      else if (tipo !== "original") (enTitulo ? vers : otros).push({ p });
      else otros.push({ p });
    }
    const porAnyo = (a, b) => (/^\/DEMOS\//.test(a.p) - /^\/DEMOS\//.test(b.p)) || (anyoDe(a.p) || 9999) - (anyoDe(b.p) || 9999) || tituloDe(a.p).localeCompare(tituloDe(b.p));
    orig.sort(porAnyo); vers.sort(porAnyo);
    const lista = [], secc = [];
    const poner = (arr, texto) => { if (!arr.length) return; secc.push({ at: lista.length, texto: texto + " (" + arr.length.toLocaleString("es-ES") + ")" }); lista.push(...arr.slice(0, MAX_RES)); };
    const qq = esc($("q").value.trim());
    poner(orig, "Originales con «" + qq + "» en el título");
    poner(vers, "Versiones y remixes");
    poner(otros, "Otras coincidencias");
    pedirCabeceras(orig.slice(0, 60).concat(vers.slice(0, 30)));
    return pintarLista(lista, "Nada con eso.", secc);
  }
  if (vista === "explorar") return pintarCarpeta();
  if (vista === "favoritos") { pedirCabeceras(favs); return pintarLista(favs.slice(), "Todavía no tienes favoritos. Pulsa la estrella de cualquier tema."); }
  if (vista === "locales") {
    pintarLista([...locales.keys()].map((n) => ({ p: "local:" + n })), "Aquí suenan los archivos .sid que tengas en tu dispositivo.");
    $("lista").insertAdjacentHTML("afterbegin", `<li class="accion"><button class="icono" data-abrir>Abrir archivos .sid…</button></li>`);
  }
}
function pintarOriginales() {
  const k = carpeta.slice(2).replace(/\/$/, "");
  const o = k && originales.get(k);
  $("ruta").innerHTML = `<button data-c="/">HVSC</button> › <button data-c="@/">Compositores originales</button>` + (o ? " › " + esc(o.nombre) : "");
  if (!stil.size) return pintarLista([], "Cargando la lista de versiones de la HVSC…");
  if (o) return pintarLista(o.items.slice().sort((a, b) => a.c.t.localeCompare(b.c.t)), "");
  const lista = [...originales].sort((a, b) => a[1].nombre.localeCompare(b[1].nombre, "es", { sensitivity: "base" }));
  ultimaLista = [];
  $("lista").innerHTML = lista.map(([key, v]) =>
    `<li class="dir" data-c="@/${esc(key)}/"><span>🎼</span><div class="txt"><b>${esc(v.nombre)}</b><small>${v.items.length} ${v.items.length === 1 ? "versión" : "versiones"}</small></div></li>`).join("");
}
function pintarCarpeta() {
  if (carpeta.startsWith("@")) return pintarOriginales();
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
  pedirCabeceras(temas.slice(0, 150));
  const enMusicos = carpeta.startsWith("/MUSICIANS/") && partes.length === 2;
  const htmlDirs = [...dirs.keys()].sort((a, b) => a.localeCompare(b)).map((d) =>
    `<li class="dir" data-c="${esc(carpeta + d + "/")}"><span>📁</span><div class="txt"><b>${esc(nombres[d] || (enMusicos ? nombrePersona(d) : d.replace(/_/g, " ")))}</b><small>${dirs.get(d).toLocaleString("es-ES")} ${dirs.get(d) === 1 ? "tema" : "temas"}</small></div></li>`).join("");
  const htmlOrig = carpeta === "/" ? `<li class="dir" data-c="@/"><span>🎼</span><div class="txt"><b>Compositores originales</b><small>${stil.size ? originales.size.toLocaleString("es-ES") + " compositores y grupos versionados en el C64" : "Temas de otros autores que sonaron en el C64"}</small></div></li>` : "";
  $("lista").innerHTML = htmlDirs + htmlOrig + temas.map((t, i) => fila(t.p, null, i)).join("");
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
  if (!actual.local && !cabeceras.has(p)) cabeceras.set(p, leerCabecera(bytes) || {});
  pintarFicha();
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
  $("r-chip").textContent = actual.info ? (ajustes.modelo === "auto" ? (mod && mod !== "UNKNOWN" && mod !== "ANY" ? mod.replace("MOS", "") : "6581") : ajustes.modelo.replace("MOS", "")) + " · " + (ajustes.motor === "residfp" ? "reSIDfp" : "SIDLite") : "Cargando…";
  $("lento").hidden = !(lento > 3 && ajustes.motor === "residfp");
  pintarFicha();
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
$("modos").onclick = (e) => { const b = e.target.closest("button[data-m]"); if (!b) return; modo = b.dataset.m; guardar("modo", modo); pintar(); $("q").focus(); };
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
const abrirFicha = () => { if (!ajustes.ficha || matchMedia("(min-width: 1000px)").matches) return; const c = $("dlg-cuerpo"); c.innerHTML = c.dataset.pendiente || ""; c.dataset.html = c.innerHTML; $("dlg-ficha").showModal(); };
$("r-portada").onclick = abrirFicha;
document.querySelector("#reproductor .r-fila .txt").onclick = abrirFicha;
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
$("motor").value = ajustes.motor; $("modelo").value = ajustes.modelo; $("conFicha").checked = ajustes.ficha;
$("conFicha").onchange = (e) => { e.stopPropagation(); ajustes.ficha = $("conFicha").checked; guardar("ajustes", ajustes); pintarFicha(); };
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
pintar(); tic(); cargarCatalogo().then(cargarStil);
