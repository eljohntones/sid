// Lo que comparten Componer y el reproductor: las canciones guardadas en el navegador y los
// enlaces que llevan una canción entera dentro (comprimida, en la parte «#c=» de la dirección).
import { FABRICA, copia, nuevaCancion } from "./instrumentos.js";
import { migrar } from "./secuenciador.js";

export const CLAVE = "componer:canciones", ACTUAL = "componer:actual";
export function todas() { try { return JSON.parse(localStorage.getItem(CLAVE) || "{}"); } catch (e) { return {}; } }
export function guardarTodas(t) { localStorage.setItem(CLAVE, JSON.stringify(t)); }
// Tus canciones, de la más reciente a la más antigua.
export function lista() { return Object.values(todas()).filter((c) => c && !c.borrada).sort((a, z) => (z.cambiada || 0) - (a.cambiada || 0)); }

export async function comprimir(txt) {
  const s = new Blob([txt]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const b = new Uint8Array(await new Response(s).arrayBuffer());
  let bin = ""; for (const x of b) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function descomprimir(b64) {
  const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
  const b = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const s = new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(s).text();
}
// Los instrumentos que no se han tocado viajan solo por su nombre.
export function paraCompartir(c) {
  const fab = FABRICA[c.maquina];
  const ins = c.instrumentos.map((x) => { const f = fab.find((y) => y.nombre === x.nombre && (y.canal || "") === (x.canal || "")); return f && JSON.stringify(f) === JSON.stringify(x) ? { f: x.nombre, c: x.canal } : x; });
  const { id, creada, cambiada, silencios, ...resto } = c;
  return JSON.stringify({ ...resto, instrumentos: ins });
}
export function desdeCompartido(txt) {
  const c = JSON.parse(txt);
  const fab = FABRICA[c.maquina];
  if (!fab || !(Array.isArray(c.bloques) || Array.isArray(c.patrones)) || !Array.isArray(c.orden)) throw new Error("no es una canción de Componer");
  c.instrumentos = c.instrumentos.map((x) => (x.f ? copia(fab.find((y) => y.nombre === x.f && (y.canal || "") === (x.c || "")) || fab[0]) : x));
  c.id = nuevaCancion().id; c.creada = c.cambiada = Date.now();
  return migrar(c);
}
// Enlace para compartir: lleva al reproductor, que abre la canción en la pestaña ♫ Componer.
export async function enlaceCancion(c, base) {
  return base + "#c=" + await comprimir(paraCompartir(c));
}
