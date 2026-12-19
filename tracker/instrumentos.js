// Instrumentos de fábrica y plantillas de «Componer».
// Cada instrumento describe, fotograma a fotograma, cómo suena una nota (ver secuenciador.js):
//   onda   SID: byte de control sin la puerta (0x10 triángulo, 0x20 sierra, 0x40 pulso, 0x80 ruido)
//          AY: 1 tono, 2 ruido, 3 tono y ruido, 4 zumbador, 5 zumbador con tono
//          Game Boy (pulso): ciclo de trabajo 0 = 12,5 %, 1 = 25 %, 2 = 50 %, 3 = 75 %
//   vol    volumen por fotograma (AY y voz de onda de la Game Boy)
//   tono   semitonos que se suman a la nota; con abs, notas fijas (percusión)
//   ruido  AY: periodo de ruido; Game Boy: registro NR43
//   adsr, pulso, filtro (SID) · env (Game Boy: volumen, sube, ritmo) · ondaGB (32 pasos)
// Un bucle b indica desde qué paso se repite la tabla (sin b, se queda en el último valor).
import { TRIANGULO, migrar } from "./secuenciador.js";

const T = (...v) => ({ v });
const B = (b, ...v) => ({ v, b });
const abs = (...v) => ({ v, abs: true });
const caida = (desde, hasta, pasos) => Array.from({ length: pasos }, (_, k) => Math.round(desde + (hasta - desde) * k / (pasos - 1)));

export const SIERRA_GB = Array.from({ length: 32 }, (_, k) => k >> 1);
export const SENO_GB = Array.from({ length: 32 }, (_, k) => Math.round(7.5 + 7.5 * Math.sin(k / 32 * 2 * Math.PI)));
export const CUADRADA_GB = Array.from({ length: 32 }, (_, k) => (k < 16 ? 15 : 0));

// Notas de la percusión (solo sirven para dibujarla; el instrumento fija el sonido).
const PERC = { bombo: 36, caja: 38, cerrado: 42, abierto: 46, platillo: 49, tom: 45 };

const SID = [
  { nombre: "Bajo", desc: "Bajo de pulso con ataque seco, el de las músicas de Rob Hubbard", onda: T(0x80, 0x40), tono: T(12, 0), adsr: [0x09, 0x88], pulso: { ini: 0x400, vel: 48, min: 0x200, max: 0xE00 } },
  { nombre: "Solista", desc: "Pulso que cambia de anchura, con vibrato: la voz principal", onda: T(0x40), adsr: [0x0A, 0xA9], pulso: { ini: 0x800, vel: 24, min: 0x300, max: 0xD00 }, vib: { prof: 0.25, vel: 0.7, ret: 12 } },
  { nombre: "Sierra", desc: "Diente de sierra brillante, para melodías y bajos", onda: T(0x20), adsr: [0x08, 0xC8], vib: { prof: 0.15, vel: 0.7, ret: 16 } },
  { nombre: "Triángulo", desc: "Sonido suave y redondo, casi una flauta", onda: T(0x10), adsr: [0x0B, 0x89], vib: { prof: 0.2, vel: 0.6, ret: 14 } },
  { nombre: "Acorde mayor", desc: "Arpegio rápido de acorde mayor: un acorde con una sola voz", onda: T(0x40), tono: B(0, 0, 4, 7), adsr: [0x00, 0xF6], pulso: { ini: 0x600, vel: 16, min: 0x300, max: 0xA00 } },
  { nombre: "Acorde menor", desc: "Arpegio rápido de acorde menor", onda: T(0x40), tono: B(0, 0, 3, 7), adsr: [0x00, 0xF6], pulso: { ini: 0x600, vel: 16, min: 0x300, max: 0xA00 } },
  { nombre: "Pad con filtro", desc: "Sierra que se abre poco a poco con el filtro", onda: T(0x20), adsr: [0x6A, 0xC9], filtro: { modo: "lp", corte: 250, vel: 6, reso: 10, min: 100, max: 1500 } },
  { nombre: "Bajo ácido", desc: "Sierra con el filtro cerrándose y resonancia alta", onda: T(0x20), adsr: [0x09, 0x00], filtro: { modo: "lp", corte: 1500, vel: -45, reso: 14, min: 80, max: 2047 } },
  { nombre: "Bombo", tipo: "bateria", nota: PERC.bombo, desc: "Golpe de ruido y tono que cae en picado", onda: T(0x80, 0x40, 0x40, 0x40, 0x10), tono: abs(70, 48, 40, 34, 30, 27, 25, 24), adsr: [0x08, 0x00], pulso: { ini: 0x800, vel: 0 } },
  { nombre: "Caja", tipo: "bateria", nota: PERC.caja, desc: "Golpe de tono y cola de ruido", onda: T(0x40, 0x80), tono: abs(52, 84, 82, 80), adsr: [0x09, 0x00], pulso: { ini: 0x800, vel: 0 } },
  { nombre: "Charles cerrado", tipo: "bateria", nota: PERC.cerrado, desc: "Ruido agudo y corto", onda: T(0x80), tono: abs(95), adsr: [0x04, 0x00] },
  { nombre: "Charles abierto", tipo: "bateria", nota: PERC.abierto, desc: "Ruido agudo que se alarga", onda: T(0x80), tono: abs(94), adsr: [0x08, 0x00] },
  { nombre: "Platillo", tipo: "bateria", nota: PERC.platillo, desc: "Ruido largo", onda: T(0x80), tono: abs(90), adsr: [0x0B, 0x00] },
  { nombre: "Tom", tipo: "bateria", nota: PERC.tom, desc: "Golpe grave con el tono cayendo", onda: T(0x80, 0x10), tono: abs(60, 45, 44, 43, 42, 41, 40), adsr: [0x09, 0x00] },
];

const AY = [
  { nombre: "Bajo", desc: "Onda cuadrada que se apaga despacio", onda: T(1), vol: T(15, 14, 13, 12, 12, 11), suelta: 3 },
  { nombre: "Solista", desc: "Cuadrada con vibrato: la voz principal", onda: T(1), vol: T(13, 15, 14, 13, 13, 13, 12), suelta: 6, vib: { prof: 0.25, vel: 0.7, ret: 10 } },
  { nombre: "Pulsado", desc: "Nota que se apaga sola, como una cuerda pulsada", onda: T(1), vol: T(15, 13, 11, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0) },
  { nombre: "Acorde mayor", desc: "Arpegio rápido de acorde mayor", onda: T(1), tono: B(0, 0, 4, 7), vol: T(...caida(14, 7, 16)) , suelta: 3 },
  { nombre: "Acorde menor", desc: "Arpegio rápido de acorde menor", onda: T(1), tono: B(0, 0, 3, 7), vol: T(...caida(14, 7, 16)), suelta: 3 },
  { nombre: "Bajo zumbador", desc: "La envolvente del chip convertida en onda: el bajo típico del AY", onda: T(4), forma: 8 },
  { nombre: "Zumbador con tono", desc: "Envolvente y tono a la vez: un sonido grueso", onda: T(5), forma: 8 },
  { nombre: "Bombo", tipo: "bateria", nota: PERC.bombo, desc: "Tono que cae en picado con un golpe de ruido", onda: T(3, 1), tono: abs(60, 40, 34, 30, 27, 25, 24), vol: T(15, 15, 14, 13, 11, 9, 6, 3, 0), ruido: T(2) },
  { nombre: "Caja", tipo: "bateria", nota: PERC.caja, desc: "Ruido con un poco de tono", onda: T(3, 2), tono: abs(50), vol: T(15, 14, 12, 10, 8, 6, 4, 2, 0), ruido: T(6) },
  { nombre: "Charles cerrado", tipo: "bateria", nota: PERC.cerrado, desc: "Ruido agudo y corto", onda: T(2), vol: T(12, 8, 4, 0), ruido: T(1) },
  { nombre: "Charles abierto", tipo: "bateria", nota: PERC.abierto, desc: "Ruido agudo que se alarga", onda: T(2), vol: T(...caida(12, 0, 13)), ruido: T(1) },
  { nombre: "Platillo", tipo: "bateria", nota: PERC.platillo, desc: "Ruido largo", onda: T(2), vol: T(...caida(13, 0, 30)), ruido: T(3) },
  { nombre: "Tom", tipo: "bateria", nota: PERC.tom, desc: "Golpe grave con el tono cayendo", onda: T(1), tono: abs(55, 52, 50, 48, 46, 45), vol: T(...caida(15, 0, 12)) },
];

const GB = [
  { nombre: "Pulso 50 %", canal: "pulso", desc: "Cuadrada pura, la voz más clásica", onda: T(2), env: [12, 0, 0], vib: { prof: 0.2, vel: 0.7, ret: 14 } },
  { nombre: "Pulso 25 %", canal: "pulso", desc: "Más fino y nasal, que se apaga despacio", onda: T(1), env: [13, 0, 4], vib: { prof: 0.2, vel: 0.7, ret: 14 } },
  { nombre: "Pulso 12,5 %", canal: "pulso", desc: "Muy fino; se apaga rápido, como una cuerda pulsada", onda: T(0), env: [13, 0, 1] },
  { nombre: "Bajo de pulso", canal: "pulso", desc: "Cuadrada sostenida para bajos", onda: T(2), env: [15, 0, 0] },
  { nombre: "Acorde mayor", canal: "pulso", desc: "Arpegio rápido de acorde mayor", onda: T(1), tono: B(0, 0, 4, 7), env: [12, 0, 3] },
  { nombre: "Acorde menor", canal: "pulso", desc: "Arpegio rápido de acorde menor", onda: T(1), tono: B(0, 0, 3, 7), env: [12, 0, 3] },
  { nombre: "Pulso que cambia", canal: "pulso", desc: "El ancho del pulso va cambiando: un sonido que se mueve", onda: B(0, 0, 0, 1, 1, 2, 2, 1, 1), env: [13, 0, 3] },
  { nombre: "Bajo de onda", canal: "onda", desc: "Triángulo grave y redondo en la voz de onda", ondaGB: TRIANGULO, vol: T(15) },
  { nombre: "Sierra de onda", canal: "onda", desc: "Diente de sierra dibujado en la voz de onda", ondaGB: SIERRA_GB, vol: T(15) },
  { nombre: "Onda suave", canal: "onda", desc: "Seno: el sonido más suave de la consola", ondaGB: SENO_GB, vol: T(15), vib: { prof: 0.2, vel: 0.6, ret: 12 } },
  { nombre: "Bombo de onda", canal: "onda", tipo: "bateria", nota: PERC.bombo, desc: "Bombo con la voz de onda: tono que cae", ondaGB: TRIANGULO, tono: abs(48, 36, 30, 26, 24, 23), vol: T(15, 15, 15, 8, 8, 4, 0) },
  { nombre: "Bombo", canal: "ruido", tipo: "bateria", nota: PERC.bombo, desc: "Ruido grave que se hunde", ruido: T(0x50, 0x60, 0x70), env: [15, 0, 1] },
  { nombre: "Caja", canal: "ruido", tipo: "bateria", nota: PERC.caja, desc: "Ruido medio, con pegada", ruido: T(0x11, 0x32), env: [14, 0, 2] },
  { nombre: "Charles cerrado", canal: "ruido", tipo: "bateria", nota: PERC.cerrado, desc: "Ruido agudo y corto", ruido: T(0x00), env: [9, 0, 1] },
  { nombre: "Charles abierto", canal: "ruido", tipo: "bateria", nota: PERC.abierto, desc: "Ruido agudo que se alarga", ruido: T(0x00), env: [9, 0, 3] },
  { nombre: "Platillo", canal: "ruido", tipo: "bateria", nota: PERC.platillo, desc: "Ruido largo", ruido: T(0x02), env: [12, 0, 5] },
  { nombre: "Ruido metálico", canal: "ruido", tipo: "bateria", nota: PERC.tom, desc: "Ruido corto y metálico, con tono", ruido: T(0x09), env: [12, 0, 2] },
];

export const FABRICA = { sid: SID, ay: AY, gb: GB };

// Qué es cada máquina, en una frase, y cómo se llaman sus voces.
export const EXPLICA = {
  sid: "Tres voces iguales. Cada una puede ser triángulo, sierra, pulso o ruido, y hay un filtro que se puede abrir y cerrar.",
  ay: "Tres voces de onda cuadrada que comparten un generador de ruido. El truco del zumbador convierte la envolvente en un bajo muy característico.",
  gb: "Cuatro voces: dos de pulso, una de onda que puedes dibujar y una de ruido para la percusión.",
};
export const VOCES = {
  sid: ["Voz 1", "Voz 2", "Voz 3"],
  ay: ["Canal A", "Canal B", "Canal C"],
  gb: ["Pulso 1", "Pulso 2", "Onda", "Ruido"],
};
export const VARIANTES = {
  sid: [["6581 (el original)", 0], ["8580 (el C64 moderno)", 1]],
  ay: [["Amstrad CPC", 0], ["ZX Spectrum 128", 1], ["Atari ST", 2]],
  gb: [["Game Boy", 0]],
};
// Canal de la Game Boy que puede tocar cada instrumento.
export function sirveParaVoz(maquina, inst, voz) {
  if (maquina !== "gb") return true;
  const canal = ["pulso", "pulso", "onda", "ruido"][voz];
  return (inst.canal || "pulso") === canal;
}

export function copia(o) { return JSON.parse(JSON.stringify(o)); }

export function bloqueVacio(numVoces, filas, nombre) {
  return { nombre, voces: Array.from({ length: numVoces }, () => Array(filas).fill(null)) };
}

export function nuevaCancion(maquina = "sid", variante = 0) {
  const voces = maquina === "gb" ? 4 : 3;
  const inst = copia(FABRICA[maquina]);
  const idx = (n, canal) => inst.findIndex((x) => x.nombre === n && (!canal || (x.canal || "pulso") === canal));
  let porVoz;
  if (maquina === "gb") porVoz = [idx("Pulso 25 %"), idx("Acorde mayor"), idx("Bajo de onda"), idx("Caja", "ruido")];
  else if (maquina === "ay") porVoz = [idx("Solista"), idx("Bajo"), idx("Caja")];
  else porVoz = [idx("Solista"), idx("Bajo"), idx("Bombo")];
  const modos = maquina === "gb" ? ["notas", "notas", "notas", "bateria"] : ["notas", "notas", "bateria"];
  return {
    v: 2, id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    titulo: "Sin título", autor: "", maquina, variante,
    velocidad: maquina === "gb" ? 7 : 6, swing: false, filas: 32,
    instrumentos: inst, patrones: Array.from({ length: voces }, () => [Array(32).fill(null)]), orden: [Array(voces).fill(0)], bucle: 0,
    escala: { tonica: 0, tipo: "mayor" }, porVoz, modos,
    creada: Date.now(), cambiada: Date.now(),
  };
}

// ---------- Plantillas ----------
// Notación compacta por pista: una palabra por fila. «.» vacío, «-» cortar,
// «Do4», «Fa#3»… nota; «@n» instrumento por nombre corto; «~» vibrato; «/» deslizar.
const NN = { Do: 0, "Do#": 1, Re: 2, "Re#": 3, Mi: 4, Fa: 5, "Fa#": 6, Sol: 7, "Sol#": 8, La: 9, "La#": 10, Si: 11 };
function pista(txt, inst, filas) {
  const out = Array(filas).fill(null);
  txt.trim().split(/\s+/).forEach((tok, f) => {
    if (f >= filas || tok === ".") return;
    if (tok === "-") { out[f] = { n: -1 }; return; }
    const m = tok.match(/^([A-Z][a-z]+#?)(\d)(.*)$/);
    if (!m) return;
    const celda = { n: NN[m[1]] + 12 * +m[2], i: inst };
    if (m[3].includes("~")) celda.e = { ...celda.e, vib: 2 };
    if (m[3].includes("/")) celda.e = { ...celda.e, des: 2 };
    out[f] = celda;
  });
  return out;
}
function bateria(patron, kit, filas) {
  // patron: una letra por fila: b bombo, c caja, h charles cerrado, a abierto, p platillo, t tom, . nada
  const out = Array(filas).fill(null);
  [...patron.replace(/\s/g, "")].forEach((ch, f) => {
    if (f < filas && kit[ch] != null) out[f] = { n: kit[ch].nota, i: kit[ch].i };
  });
  return out;
}
const rep = (s, n) => Array(n).fill(s).join(" ");


export const PLANTILLAS = [
  {
    id: "gb-menu", nombre: "Melodía de menú de Game Boy", maquina: "gb",
    desc: "Melodía de pulso, acordes en arpegio, bajo en la voz de onda y batería de ruido.",
    crear() {
      const c = nuevaCancion("gb");
      const I = (n, canal) => c.instrumentos.findIndex((x) => x.nombre === n && (!canal || (x.canal || "pulso") === canal));
      const kit = { b: { nota: 36, i: I("Bombo", "ruido") }, c: { nota: 38, i: I("Caja", "ruido") }, h: { nota: 42, i: I("Charles cerrado", "ruido") } };
      const lead = I("Pulso 25 %"), may = I("Acorde mayor"), men = I("Acorde menor"), bajo = I("Bajo de onda");
      const F = 32;
      const A = {
        nombre: "A", voces: [
          pista("Mi5 . Sol5 . Do6 . . . Si5 . Sol5 . Mi5 . . . La5 . . . Do6 . Si5 . La5 . Mi5 . . . . .", lead, F),
          pista("Do4 . . . . . . . . . . . . . . . La3 . . . . . . . . . . . . . . .", null, F).map((x, k) => x && { ...x, i: k < 16 ? may : men }),
          pista("Do3 - Do4 - Do3 - Do4 - Do3 - Do4 - Do3 - Do4 - La2 - La3 - La2 - La3 - La2 - La3 - La2 - La3 -", bajo, F),
          bateria("b.h.c.h.b.b.c.h. b.h.c.h.b.b.c.hh", kit, F),
        ]
      };
      const B = {
        nombre: "B", voces: [
          pista("Fa5 . La5 . Do6 . . . La5 . Fa5 . Do5 . . . Re5 . Sol5 . Si5 . . . La5 . Sol5 . Fa5 . Re5 .", lead, F),
          pista("Fa3 . . . . . . . . . . . . . . . Sol3 . . . . . . . . . . . . . . .", may, F),
          pista("Fa2 - Fa3 - Fa2 - Fa3 - Fa2 - Fa3 - Fa2 - Fa3 - Sol2 - Sol3 - Sol2 - Sol3 - Sol2 - Sol3 - Sol2 - Sol3 -", bajo, F),
          bateria("b.h.c.h.b.b.c.h. b.h.c.h.b.c.cccc", kit, F),
        ]
      };
      c.titulo = "Menú de Game Boy"; c.velocidad = 7; c.bloques = [A, B]; c.orden = [0, 1];
      return c;
    },
  },
  {
    id: "sid-hubbard", nombre: "Bajo de Commodore a lo Hubbard", maquina: "sid",
    desc: "Bajo que salta de octava, solista con vibrato y una voz que alterna batería y acordes.",
    crear() {
      const c = nuevaCancion("sid", 0);
      const I = (n) => c.instrumentos.findIndex((x) => x.nombre === n);
      const bajo = I("Bajo"), solo = I("Solista"), bo = I("Bombo"), ca = I("Caja"), may = I("Acorde mayor"), men = I("Acorde menor");
      const F = 32;
      // Voz 3: batería y acordes en la misma voz, como hacía Hubbard para ahorrar voces.
      const mezcla = (raiz1, t1, raiz2, t2) => {
        const out = Array(F).fill(null);
        for (let f = 0; f < F; f++) {
          const m = f % 8;
          if (m === 0) out[f] = { n: 36, i: bo };
          else if (m === 4) out[f] = { n: 38, i: ca };
          else if (m === 2) out[f] = { n: (f < 16 ? raiz1 : raiz2), i: f < 16 ? t1 : t2 };
        }
        return out;
      };
      const A = {
        nombre: "A", voces: [
          pista(rep("Do2 Do3", 8) + " " + rep("La1 La2", 8), bajo, F),
          pista("Sol4~ . . . . . . . Mi4 . Sol4 . La4 . Sol4 . Mi4~ . . . . . . . Do4 . Re4 . Mi4 . . .", solo, F),
          mezcla(48, may, 45, men),
        ]
      };
      const B = {
        nombre: "B", voces: [
          pista(rep("Fa1 Fa2", 8) + " " + rep("Sol1 Sol2", 8), bajo, F),
          pista("La4~ . . . . . Sol4 . Fa4 . Mi4 . Re4 . . . Mi4 . Fa4 . Sol4/ . . . Si4~ . . . . . . .", solo, F),
          mezcla(41, may, 43, may),
        ]
      };
      c.titulo = "A lo Hubbard"; c.velocidad = 6; c.bloques = [A, B]; c.orden = [0, 1];
      c.porVoz = [solo, bajo, bo];
      return c;
    },
  },
  {
    id: "sid-arpegios", nombre: "Arpegios del Commodore 64", maquina: "sid", variante: 1,
    desc: "Acordes en arpegio rápido, bajo con filtro y melodía de triángulo, en un SID 8580.",
    crear() {
      const c = nuevaCancion("sid", 1);
      const I = (n) => c.instrumentos.findIndex((x) => x.nombre === n);
      const may = I("Acorde mayor"), men = I("Acorde menor"), bajo = I("Bajo ácido"), tri = I("Triángulo");
      const F = 32;
      const acordes = (a) => { const out = Array(F).fill(null); a.forEach(([f, n, i]) => (out[f] = { n, i })); return out; };
      const A = {
        nombre: "A", voces: [
          acordes([[0, 57, men], [8, 57, men], [16, 53, may], [24, 53, may]]),
          pista("La1 . La2 . La1 . La2 . La1 . La2 . Sol1 . Sol2 . Fa1 . Fa2 . Fa1 . Fa2 . Fa1 . Mi2 . Fa2 . Sol2 .", bajo, F),
          pista("Mi5~ . . . . . . . Do5 . Re5 . Mi5 . . . Fa5~ . . . . . . . Mi5 . Re5 . Do5 . . .", tri, F),
        ]
      };
      const B = {
        nombre: "B", voces: [
          acordes([[0, 48, may], [8, 48, may], [16, 55, may], [24, 55, may]]),
          pista("Do2 . Do3 . Do2 . Do3 . Do2 . Do3 . Do2 . Do3 . Sol1 . Sol2 . Sol1 . Sol2 . Sol1 . Sol2 . Si1 . Re2 .", bajo, F),
          pista("Sol5~ . . . . . . . Mi5 . Do5 . Mi5 . . . Re5~ . . . . . . . Si4 . Do5 . Re5 . . .", tri, F),
        ]
      };
      c.titulo = "Arpegios"; c.velocidad = 5; c.bloques = [A, B]; c.orden = [0, 1];
      c.porVoz = [may, bajo, tri]; c.modos = ["notas", "notas", "notas"];
      c.escala = { tonica: 9, tipo: "menor" };
      return c;
    },
  },
  {
    id: "ay-intro", nombre: "Intro de Amstrad", maquina: "ay",
    desc: "El bajo zumbador del AY, una melodía cuadrada y batería de ruido.",
    crear() {
      const c = nuevaCancion("ay", 0);
      const I = (n) => c.instrumentos.findIndex((x) => x.nombre === n);
      const zum = I("Bajo zumbador"), solo = I("Solista"), bo = I("Bombo"), ca = I("Caja"), ch = I("Charles cerrado");
      const kit = { b: { nota: 36, i: bo }, c: { nota: 38, i: ca }, h: { nota: 42, i: ch } };
      const F = 32;
      const A = {
        nombre: "A", voces: [
          pista("Re2 . . Re2 . . Re3 . Re2 . . Re2 . . Do3 . La#1 . . La#1 . . La#2 . La#1 . . La#1 . . La2 .", zum, F),
          pista("Re5~ . . . La4 . Re5 . Fa5 . . . Mi5 . Re5 . Re5~ . . . . . Do5 . La#4 . La4 . La#4 . . .", solo, F),
          bateria("b.h.c.h.b.h.c.hh b.h.c.h.b.bbc.hh", kit, F),
        ]
      };
      const B = {
        nombre: "B", voces: [
          pista("Sol1 . . Sol1 . . Sol2 . Sol1 . . Sol1 . . Fa2 . La1 . . La1 . . La2 . La1 . . La1 . . Do#3 .", zum, F),
          pista("Re5~ . . . Do5 . La#4 . La4 . . . Sol4 . La4 . La4~ . . . . . . . Do#5 . Mi5 . La5~ . . .", solo, F),
          bateria("b.h.c.h.b.h.c.hh b.h.c.h.b.c.cccc", kit, F),
        ]
      };
      c.titulo = "Intro de Amstrad"; c.velocidad = 6; c.bloques = [A, B]; c.orden = [0, 1];
      c.porVoz = [solo, zum, ca];
      c.escala = { tonica: 2, tipo: "menor" };
      return c;
    },
  },
];

// Las plantillas se escriben como secciones con todas las voces (formato 1) y se pasan al 2.
for (const p of PLANTILLAS) { const crear = p.crear; p.crear = () => { const c = crear(); if (c.bloques) { c.v = 1; delete c.patrones; } return migrar(c); }; }

export const ESCALAS = {
  mayor: [0, 2, 4, 5, 7, 9, 11], menor: [0, 2, 3, 5, 7, 8, 10], pentatonica: [0, 2, 4, 7, 9],
  "pentatónica menor": [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10], dórica: [0, 2, 3, 5, 7, 9, 10], cromática: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
