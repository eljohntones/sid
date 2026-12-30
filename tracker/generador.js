// Generador de melodías de «Componer»: devuelve una canción normal (formato 2) a partir de unos
// parámetros. No lanza notas sueltas al azar: elige una rueda de acordes, inventa un motivo corto
// (ritmo y movimiento), lo repite con cambios y lo cierra en la tónica, como en una canción de juego.
//
//   generar({ maquina, variante, estilo, sonido, segundos, bateria, velocidad, tonica, escala, notas, semilla })
//     estilo, sonido   id de ESTILOS y SONIDOS, o "sorpresa"
//     bateria          "auto" (lo propio del estilo), "si" o "no"
//     velocidad, notas -1 menos · 0 lo propio del estilo · 1 más
//     tonica           0-11 o null (al azar)      escala   "mayor", "menor", "dórica" o null (la del estilo)
//     segundos         hasta JINGLE_MAX sale un jingle: una idea y su remate, que suena una vez
//     semilla          la misma semilla con los mismos parámetros da la misma canción
import { hzDe, MAQUINAS, TRIANGULO, NOMBRES } from "./secuenciador.js";
import { nuevaCancion, ESCALAS, SIERRA_GB, SENO_GB } from "./instrumentos.js";

export const FILAS = 32;      // dos compases de 16 filas por sección
export const JINGLE_MAX = 10; // segundos
const LARGA = 180;            // a partir de aquí, la canción va por actos, con partes nuevas

// vel: fotogramas por fila a 50 Hz · dens: notas por tiempo (0-1) · salto: cuánto se aleja de los grados vecinos
// acordes: grados de la escala, uno por compase (cuatro compases)
export const ESTILOS = {
  frenetico: { nombre: "Frenético", desc: "Muy rápido, bajo a saltos de octava y melodía sin respiro",
    vel: [3, 4], escalas: ["menor", "dórica"], dens: 0.85, salto: 0.35, sinc: 0.25, alto: 0, bajo: ["octavas", "metralla"], acomp: ["golpes", "arpegio"], bateria: true,
    ritmos: ["b.h.c.h.b.b.c.h.", "b.hhc.h.bhb.c.hh", "b.b.c.b.b.b.c.cc"],
    acordes: [[0, 5, 2, 6], [0, 6, 5, 6], [0, 0, 5, 6], [0, 3, 5, 4]], nombres: ["Persecución", "Sin frenos", "Alarma roja", "Última vida", "Contrarreloj", "Escape del reactor"] },
  calmado: { nombre: "Calmado", desc: "Lento, notas largas y pocos saltos",
    vel: [8, 10], escalas: ["mayor"], dens: 0.22, salto: 0.12, sinc: 0.05, alto: 0, bajo: ["largo", "quintas"], acomp: ["largo", "arpegio"], bateria: false,
    ritmos: ["b.......c.......", "b...h...c...h..."],
    acordes: [[0, 4, 5, 3], [0, 3, 0, 4], [0, 5, 3, 4], [0, 2, 3, 3]], nombres: ["Pantalla de guardado", "Lago en calma", "Nubes de 8 bits", "Hoguera", "Barca de madrugada", "Jardín flotante"] },
  heroico: { nombre: "Heroico", desc: "Marcha de aventura: bajo al galope y melodía que sube",
    vel: [5, 6], escalas: ["menor", "mayor"], dens: 0.5, salto: 0.4, sinc: 0.1, alto: 0, bajo: ["galope", "octavas"], acomp: ["golpes", "largo"], bateria: true,
    ritmos: ["b..bc..bb..bc.cc", "b.b.c...b.b.c.c.", "b..hc..hb.bhc..h"],
    acordes: [[0, 5, 2, 6], [0, 6, 5, 4], [0, 3, 6, 2], [0, 5, 3, 4]], nombres: ["La espada perdida", "Hacia la fortaleza", "El último caballero", "Tierra de dragones", "Estandarte al viento", "Pantalla de título"] },
  alegre: { nombre: "Alegre", desc: "Saltarín y en escala mayor, de juego de plataformas",
    vel: [5, 6], escalas: ["mayor"], dens: 0.58, salto: 0.32, sinc: 0.3, alto: 3, bajo: ["quintas", "octavas"], acomp: ["golpes", "arpegio"], bateria: true,
    ritmos: ["b.h.c.h.b.b.c.h.", "b.h.c.hbb.h.c.h.", "b...c...b.b.c..."],
    acordes: [[0, 4, 5, 3], [0, 3, 4, 0], [0, 5, 1, 4], [0, 3, 0, 4]], nombres: ["Saltos y monedas", "Mundo 1", "Setas y nubes", "Tarde de recreativos", "Fase de bonus", "El conejo cohete"] },
  misterioso: { nombre: "Misterioso", desc: "Escala menor, huecos y arpegios que dan vueltas",
    vel: [7, 8], escalas: ["dórica", "menor"], dens: 0.32, salto: 0.3, sinc: 0.25, alto: 0, bajo: ["largo", "quintas"], acomp: ["arpegio"], bateria: false,
    ritmos: ["b.......c...h...", "b...h.h.c....h.."],
    acordes: [[0, 0, 3, 3], [0, 6, 0, 5], [0, 1, 0, 6], [0, 5, 3, 4]], nombres: ["La cripta inundada", "Puerta sin llave", "Niebla en el muelle", "El mapa incompleto", "Biblioteca hundida", "Pasadizo secreto"] },
  terror: { nombre: "Terror", desc: "Grave y disonante: notas que chocan y silencios",
    vel: [8, 10], escalas: ["menor"], dens: 0.25, salto: 0.5, sinc: 0.3, alto: -5, bajo: ["zumbido", "largo"], acomp: ["disonante"], bateria: false, cromo: 0.35,
    ritmos: ["b..b............", "b..b......t....."],
    acordes: [[0, 0, 1, 0], [0, 1, 0, 6], [0, 0, 5, 1]], nombres: ["Algo en el sótano", "No mires atrás", "La casa del pantano", "Teléfono a las tres", "Carne de cañería", "El inquilino"] },
  melancolico: { nombre: "Melancólico", desc: "Balada en menor, con el bajo bajando poco a poco",
    vel: [7, 8], escalas: ["menor"], dens: 0.36, salto: 0.22, sinc: 0.12, alto: 0, bajo: ["quintas", "largo"], acomp: ["arpegio", "largo"], bateria: false,
    ritmos: ["b...h...c...h...", "b.....b.c......."],
    acordes: [[0, 6, 5, 4], [0, 3, 5, 6], [0, 5, 2, 6], [5, 6, 0, 0]], nombres: ["Continuar: 9, 8, 7…", "Lluvia en el arcade", "Créditos finales", "Cinta desmagnetizada", "Último tren", "Game over"] },
  bailable: { nombre: "Bailable", desc: "Bombo en cada tiempo y bajo a contratiempo",
    vel: [6, 6], escalas: ["menor", "dórica"], dens: 0.5, salto: 0.25, sinc: 0.45, alto: 0, bajo: ["contratiempo", "octavas"], acomp: ["golpes", "arpegio"], bateria: true,
    ritmos: ["b.a.b.a.b.a.b.a.", "b.a.c.a.b.a.c.a.", "b.a.c.a.bba.c.ah"],
    acordes: [[0, 5, 2, 6], [0, 0, 5, 6], [0, 3, 5, 6], [0, 6, 5, 6]], nombres: ["Discoteca pixelada", "Neón y sudor", "Pista 3", "Sábado en la demoparty", "Láser verde", "Bola de espejos"] },
};

export const SONIDOS = {
  clasico: { nombre: "Clásico", desc: "El de siempre en cada máquina" },
  suave: { nombre: "Suave", desc: "Redondo, casi de flauta" },
  brillante: { nombre: "Brillante", desc: "Agudo y con filo" },
  acido: { nombre: "Ácido", desc: "Grueso y retorcido, con el bajo delante" },
  pulsado: { nombre: "Pulsado", desc: "Notas cortas, como una cuerda" },
};

// ---------- Azar con semilla ----------
function azar(semilla) {
  let a = semilla >>> 0;
  const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ent = (min, max) => min + Math.floor(r() * (max - min + 1));
  const uno = (l) => l[Math.floor(r() * l.length)];
  const peso = (l) => { let s = l.reduce((x, [, p]) => x + p, 0) * r(); for (const [v, p] of l) if ((s -= p) <= 0) return v; return l[0][0]; };
  return { r, ent, uno, peso, si: (p) => r() < p };
}

// ---------- Instrumentos propios de la canción generada ----------
const T = (...v) => ({ v });
const caida = (a, b, n) => Array.from({ length: n }, (_, k) => Math.round(a + (b - a) * k / (n - 1)));
function instrumentos(maquina, sonido, A) {
  const vib = { prof: A.uno([0.15, 0.2, 0.25]), vel: A.uno([0.6, 0.7, 0.8]), ret: A.ent(10, 16) };
  if (maquina === "sid") {
    const pulso = (ini, vel) => ({ ini, vel, min: 0x200, max: 0xE00 });
    const deriva = A.uno([14, 24, 36]);
    return {
      clasico: { voz: { onda: T(0x40), adsr: [0x09, 0xA9], pulso: pulso(A.uno([0x500, 0x800]), deriva), vib }, bajo: { onda: T(0x80, 0x40), tono: T(12, 0), adsr: [0x09, 0x88], pulso: pulso(0x400, 48) }, acorde: { onda: T(0x40), adsr: [0x09, 0x46], pulso: pulso(0x600, 16) } },
      suave: { voz: { onda: T(0x10), adsr: [0x2B, 0xA9], vib }, bajo: { onda: T(0x10), adsr: [0x0A, 0xA8] }, acorde: { onda: T(0x10), adsr: [0x1A, 0x57] } },
      brillante: { voz: { onda: T(0x20), adsr: [0x08, 0xC8], vib }, bajo: { onda: T(0x40), adsr: [0x09, 0x88], pulso: pulso(0x800, 30) }, acorde: { onda: T(0x20), adsr: [0x08, 0x35] } },
      acido: { voz: { onda: T(0x40), adsr: [0x09, 0xA9], pulso: pulso(0x300, 40), vib }, bajo: { onda: T(0x20), adsr: [0x09, 0x44], filtro: { modo: "lp", corte: A.ent(1000, 1700), vel: -A.ent(25, 60), reso: A.ent(11, 15), min: 90, max: 2047 } }, acorde: { onda: T(0x40), adsr: [0x08, 0x35], pulso: pulso(0x300, 24) } },
      pulsado: { voz: { onda: T(0x40), adsr: [0x0A, 0x08], pulso: pulso(A.uno([0x300, 0x600]), deriva) }, bajo: { onda: T(0x20, 0x40), adsr: [0x09, 0x05], pulso: pulso(0x700, 20) }, acorde: { onda: T(0x40), adsr: [0x08, 0x05], pulso: pulso(0x400, 12) } },
    }[sonido];
  }
  if (maquina === "ay") {
    const cuerda = T(15, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 4, 3, 3, 2, 2, 1, 0);
    const voz = { onda: T(1), vol: T(13, 15, 14, 13, 13, 13, 12), suelta: 6, vib }, bajo = { onda: T(1), vol: T(15, 14, 13, 12, 12, 11), suelta: 3 }, acorde = { onda: T(1), vol: T(...caida(12, 5, 20)), suelta: 3 };
    return {
      clasico: { voz, bajo, acorde },
      suave: { voz: { onda: T(1), vol: T(6, 8, 10, 11, 12, 12, 11), suelta: 12, vib }, bajo: { onda: T(1), vol: T(12, 12, 11, 11, 10), suelta: 6 }, acorde: { onda: T(1), vol: T(4, 6, 8, 8, 7, 7, 6), suelta: 8 } },
      brillante: { voz: { onda: T(3, 1), ruido: T(1), vol: T(15, 15, 14, 14, 13), suelta: 4, vib }, bajo: { onda: T(5), forma: 8 }, acorde: { onda: T(1), vol: T(...caida(13, 4, 12)), suelta: 2 } },
      acido: { voz, bajo: { onda: T(4), forma: A.uno([8, 10]) }, acorde },
      pulsado: { voz: { onda: T(1), vol: cuerda }, bajo: { onda: T(1), vol: T(...caida(15, 3, 14), 0) }, acorde: { onda: T(1), vol: T(...caida(12, 0, 9)) } },
    }[sonido];
  }
  const p = (onda, env, mas) => ({ canal: "pulso", onda, env, ...mas }), w = (ondaGB, mas) => ({ canal: "onda", ondaGB, vol: T(15), ...mas });
  return {
    clasico: { voz: p(T(1), [13, 0, 5], { vib }), bajo: w(TRIANGULO), acorde: p(T(2), [8, 0, 2]) },
    suave: { voz: p(T(2), [10, 0, 6], { vib }), bajo: w(SENO_GB), acorde: p(T(2), [6, 0, 3]) },
    brillante: { voz: p(T(0), [14, 0, 5], { vib }), bajo: w(SIERRA_GB), acorde: p(T(0), [9, 0, 2]) },
    acido: { voz: p({ v: [0, 0, 0, 1, 1, 2, 2, 1, 1], b: 0 }, [13, 0, 5], { vib }), bajo: w(SIERRA_GB), acorde: p(T(1), [9, 0, 1]) },
    pulsado: { voz: p(T(A.uno([0, 1])), [14, 0, 1]), bajo: w(TRIANGULO, { vol: T(15, 15, 15, 15, 15, 8, 8, 4, 4, 0) }), acorde: p(T(0), [9, 0, 1]) },
  }[sonido];
}

// ---------- Música ----------
const mod = (n, m) => ((n % m) + m) % m;
export function generar(op = {}) {
  const semilla = op.semilla ?? Math.floor(Math.random() * 4294967296);
  const A = azar(semilla);
  const estilo = ESTILOS[op.estilo] ? op.estilo : A.uno(Object.keys(ESTILOS)), E = ESTILOS[estilo];
  const sonido = SONIDOS[op.sonido] ? op.sonido : A.uno(Object.keys(SONIDOS));
  const maquina = MAQUINAS[op.maquina] ? op.maquina : "sid", variante = op.variante || 0;
  const c = nuevaCancion(maquina, variante), hz = hzDe(c), gb = maquina === "gb";
  const tonica = op.tonica ?? A.ent(0, 11), tipo = ESCALAS[op.escala] && ESCALAS[op.escala].length === 7 ? op.escala : A.uno(E.escalas);
  const esc = ESCALAS[tipo];
  const conBateria = op.bateria === "si" || (op.bateria !== "no" && E.bateria);
  const dens = Math.max(0.1, Math.min(1, E.dens + 0.25 * (op.notas || 0)));
  c.velocidad = Math.max(3, Math.min(16, Math.round(A.ent(E.vel[0], E.vel[1]) * [1.35, 1, 0.75][(op.velocidad || 0) + 1] * hz / 50)));
  const jingle = (op.segundos || 30) <= JINGLE_MAX;
  let compases = 4;                       // compases de una frase
  if (jingle) {
    // El tempo se ajusta para que un número entero de compases dure lo pedido, sin alejarse mucho del estilo.
    let mejor = Infinity; const ideal = c.velocidad;
    for (let n = 1; n <= 16; n++) {
      const v = Math.round(op.segundos * hz / (16 * n)); if (v < 3 || v > 14) continue;
      const nota = Math.abs(Math.log(v / ideal)) + 4 * Math.abs(16 * n * v / hz - op.segundos) / op.segundos;
      if (nota < mejor) { mejor = nota; compases = n; c.velocidad = v; }
    }
  }
  c.filas = jingle ? 16 : FILAS; c.escala = { tonica, tipo };

  // Instrumentos: los de fábrica (para poder seguir componiendo) y los tres de esta melodía.
  const I = {}, propios = instrumentos(maquina, sonido, A);
  for (const [k, nombre] of [["voz", "Melodía"], ["bajo", "Bajo generado"], ["acorde", "Acordes generados"]]) {
    I[k] = c.instrumentos.push({ nombre, desc: `Del generador: ${SONIDOS[sonido].nombre.toLowerCase()}`, ...propios[k] }) - 1;
  }
  const golpe = (n) => { const i = c.instrumentos.findIndex((x) => x.nombre === n && (!gb || x.canal === "ruido")); return i < 0 ? null : { n: c.instrumentos[i].nota, i }; };
  const kit = { b: golpe("Bombo"), c: golpe("Caja"), h: golpe("Charles cerrado"), a: golpe("Charles abierto"), t: golpe(gb ? "Ruido metálico" : "Tom"), p: golpe("Platillo") };

  // Nota de un grado de la escala (puede pasar de 7 o ser negativo) sobre una octava.
  const grado = (g, oct) => 12 * oct + tonica + esc[mod(g, 7)] + 12 * Math.floor(g / 7);
  const enRango = (n, min, max) => { while (n < min) n += 12; while (n > max) n -= 12; return n; };
  // Arpegio del acorde de tríada que sale sobre un grado: 0xy.
  const arpDe = (g) => { const x = grado(g + 2, 0) - grado(g, 0), y = grado(g + 4, 0) - grado(g, 0); return (x << 4) | y; };

  // Rueda de acordes de cada parte: un acorde por compase. La B usa otra.
  const ruedas = { A: A.uno(E.acordes) }; ruedas.B = A.uno(E.acordes.filter((x) => x !== ruedas.A)) || ruedas.A; ruedas.C = ruedas.A;
  const patBajo = { A: A.uno(E.bajo) }; patBajo.B = A.uno(E.bajo); patBajo.C = "largo";
  const patAcomp = { A: A.uno(E.acomp) }; patAcomp.B = A.uno(E.acomp); patAcomp.C = E.acomp.includes("disonante") ? "disonante" : "arpegio";
  const ritmo = { A: A.uno(E.ritmos), B: A.uno(E.ritmos) }; ritmo.C = ritmo.A;
  // Partes de más para las canciones largas: «A1», «B1», «C1»… hacen el mismo papel que A, B y C con otra música.
  const papel = (parte) => parte[0];
  function parteNueva(p) {
    if (ruedas[p]) return;
    const q = papel(p), usadas = Object.values(ruedas);
    ruedas[p] = A.uno(E.acordes.filter((x) => !usadas.includes(x))) || A.uno(E.acordes);
    patBajo[p] = q === "C" ? "largo" : A.uno(E.bajo);
    patAcomp[p] = q === "C" ? patAcomp.C : A.uno(E.acomp);
    ritmo[p] = A.uno(E.ritmos);
  }

  // ---- Melodía: un motivo por parte ----
  // Ritmo de un compase: cada tiempo (4 filas) se rellena según la densidad.
  function ritmoDe(d) {
    const ini = [];
    for (let t = 0; t < 4; t++) {
      const f = t * 4;
      const cel = A.peso([
        [[], t === 0 ? 0.02 : Math.max(0, 0.75 - d * 1.5)], [[0], 1.1 - d * 0.9], [[0, 2], 0.25 + d], [[0, 3], 0.15 + E.sinc], [[2], t === 0 ? 0 : E.sinc * 0.9],
        [[0, 2, 3], Math.max(0, d - 0.25)], [[0, 1, 2], Math.max(0, d - 0.4) * 0.8], [[0, 1, 2, 3], Math.max(0, d - 0.55) * 2.2],
      ]);
      cel.forEach((k) => ini.push(f + k));
    }
    return ini;
  }
  // Movimiento: pasos en grados de la escala desde la nota de acorde con la que empieza el compás.
  function motivo(d) {
    const ini = ritmoDe(d), pasos = []; let dir = A.si(0.5) ? 1 : -1, ant = 0;
    ini.forEach((_, k) => {
      if (k === 0) return pasos.push(0);
      if (Math.abs(ant) > 2) { dir = -Math.sign(ant); ant = dir; }          // tras un salto, se vuelve por pasos
      else if (A.si(E.salto)) ant = dir * A.ent(2, 4);
      else { if (A.si(0.3)) dir = -dir; ant = A.si(0.14) ? 0 : dir; }
      pasos.push(ant);
    });
    return { ini, pasos };
  }
  const motivos = {};
  const centro = gb ? 60 : 57;                                                // La4, más o menos
  const min = centro - 7 + E.alto, max = centro + 13 + E.alto;

  const aGrado = (n) => { let mejor = 0, dif = 99; for (let g = 0; g < 63; g++) { const d = Math.abs(grado(g, 0) - n); if (d < dif) { dif = d; mejor = g; } } return mejor; };
  function notaAcorde(acorde, cerca) {
    let mejor = null, dif = 99;
    for (const s of [0, 2, 4]) for (let o = -1; o < 9; o++) { const g = acorde + s + 7 * o, n = grado(g, 0); if (n < min || n > max) continue; const d = Math.abs(g - cerca) + (s === 0 ? 0 : 0.3); if (d < dif) { dif = d; mejor = g; } }
    return mejor ?? cerca;
  }
  // Una frase son cuatro compases: motivo, respuesta, motivo sobre otro acorde y cierre.
  function melodia(parte, cierra) {
    const q = papel(parte), alto = q === "B" ? 4 : q === "C" ? -2 : 0, d = q === "C" ? Math.max(0.12, dens - 0.25) : q === "B" ? Math.min(1, dens + 0.08) : dens;
    const m = (motivos[parte] ||= { a: motivo(d), b: motivo(d), inicio: aGrado(centro + 3 + E.alto + alto), fin: A.uno([[0, 4], [0, 6], [0, 2, 4], [0, 3, 6]]), crom: A.r() });
    const pista = Array(FILAS * 2).fill(null), rueda = ruedas[parte], C2 = azar(Math.floor(m.crom * 1e9)); let g = m.inicio;
    for (let k = 0; k < 4; k++) {
      const ac = rueda[k];
      if (k === 3) {
        // Cierre: pocas notas hasta la tónica (si la frase cierra) o hasta una nota del acorde.
        const meta = cierra ? notaAcorde(0, g) - mod(notaAcorde(0, g), 7) : notaAcorde(ac, g);
        const fin = enRangoGrado(cierra ? meta : notaAcorde(ac, g));
        m.fin.forEach((f, j) => { const falta = m.fin.length - 1 - j; pista[48 + f] = { n: nota(fin + (g >= fin ? falta : -falta), C2, falta), larga: falta === 0 }; });
        g = fin; continue;
      }
      const mot = k === 1 ? m.b : m.a;
      g = notaAcorde(ac, k === 0 ? m.inicio : g);
      mot.ini.forEach((f, j) => {
        g += mot.pasos[j];
        if (f % 8 === 0 && j) g = notaAcorde(ac, g);                          // en los tiempos fuertes, nota del acorde
        g = enRangoGrado(g);
        pista[k * 16 + f] = { n: nota(g, C2, f % 4) };
      });
    }
    // Celdas: vibrato en las notas largas, silencio tras las que acaban frase.
    const out = Array(FILAS * 2).fill(null), pos = pista.map((x, f) => (x ? f : -1)).filter((f) => f >= 0);
    pos.forEach((f, j) => {
      const dura = (pos[j + 1] ?? FILAS * 2) - f, celda = { n: pista[f].n, i: I.voz };
      if (dura >= 6 && sonido !== "pulsado") celda.fx = [["4", estilo === "terror" ? 0x36 : 0x72]];
      else if (j && dura <= 4 && A.si(estilo === "terror" ? 0.3 : 0.06) && f - pos[j - 1] <= 4) celda.fx = [["3", 0x0A]];
      out[f] = celda;
      const corte = f + Math.max(2, dura > 8 ? 8 : dura);
      if (dura > 8 && !out[corte]) out[corte] = { n: -1 };
    });
    return out;
  }
  function enRangoGrado(g) { while (grado(g, 0) > max) g -= 7; while (grado(g, 0) < min) g += 7; return g; }
  // En «Terror», algunas notas de paso se salen medio tono de la escala.
  function nota(g, R, debil) { const n = grado(g, 0); return E.cromo && debil && R.si(E.cromo) ? n + (R.si(0.5) ? 1 : -1) : n; }

  // ---- Bajo ----
  const bMin = maquina === "sid" ? 21 : 24;
  function bajo(parte) {
    const out = Array(16 * compases).fill(null), rueda = ruedas[parte], tipoB = patBajo[parte];
    for (let k = 0; k < compases; k++) {
      const raiz = enRango(grado(rueda[k], 2), bMin, bMin + 11), quinta = raiz + grado(rueda[k] + 4, 0) - grado(rueda[k], 0), b = k * 16;
      const pon = (f, n, largo) => { out[b + f] = { n, i: I.bajo }; if (largo && b + f + largo < out.length && !out[b + f + largo]) out[b + f + largo] = { n: -1 }; };
      if (tipoB === "octavas") for (let f = 0; f < 16; f += 2) pon(f, f % 4 ? raiz + 12 : raiz);
      else if (tipoB === "metralla") for (let f = 0; f < 16; f++) { if (f % 4 !== 3 || f === 15) pon(f, f % 8 === 6 ? raiz + 12 : raiz); }
      else if (tipoB === "galope") for (let f = 0; f < 16; f += 4) { pon(f, raiz); pon(f + 2, f === 12 ? quinta : raiz); pon(f + 3, f === 12 ? quinta : raiz); }
      else if (tipoB === "contratiempo") for (let f = 0; f < 16; f += 4) pon(f + 2, f === 12 ? raiz + 12 : raiz, 2);
      else if (tipoB === "quintas") { pon(0, raiz); pon(6, raiz); pon(8, quinta); pon(12, raiz + 12); }
      else if (tipoB === "zumbido") { pon(0, raiz); pon(11, raiz + 1, 2); }
      else { pon(0, raiz); if (k % 2) pon(12, quinta); }
    }
    return out;
  }

  // ---- Acordes ----
  function acomp(parte) {
    const out = Array(16 * compases).fill(null), rueda = ruedas[parte], tipoA = patAcomp[parte], base = gb ? 48 : 45;
    for (let k = 0; k < compases; k++) {
      const g = rueda[k], raiz = enRango(grado(g, 3), base - 3, base + 8), b = k * 16, ar = arpDe(g);
      const cel = (fx) => ({ n: raiz, i: I.acorde, fx: [["0", fx]] });
      if (tipoA === "largo") { out[b] = cel(ar); out[b + 8] = cel(ar); }
      else if (tipoA === "golpes") for (const f of [2, 6, 10, 14]) out[b + f] = cel(ar);
      else if (tipoA === "disonante") { out[b + 4] = cel(A.uno([0x16, 0x36, 0x61])); if (k % 2) out[b + 10] = cel(0x16); }
      else { const orden = [0, 2, 4, 7, 4, 2, 4, 2]; for (let f = 0; f < 16; f += 2) out[b + f] = { n: enRango(raiz + grado(g + orden[f / 2], 0) - grado(g, 0), base - 3, base + 24), i: I.acorde }; }
    }
    return out;
  }

  // ---- Batería ----
  function bateria(parte, remate) {
    const out = Array(16 * compases).fill(null), s = ritmo[parte];
    for (let f = 0; f < out.length; f++) { const g = kit[s[f % 16]]; if (g) out[f] = { ...g }; }
    if (remate) { const fin = A.uno(["c.c.cccc", "c.cctttt", "b.c.ccct"]); [...fin].forEach((x, k) => { out[56 + k] = kit[x] ? { ...kit[x] } : null; }); }
    return out;
  }
  // En las máquinas de tres voces, batería y acordes comparten voz: mandan bombo y caja, y el
  // acorde vuelve a sonar dos filas después (el truco de los músicos del C64).
  function mezclar(bat, aco) {
    const out = Array(bat.length).fill(null); let ultimo = null;
    for (let f = 0; f < out.length; f++) {
      if (aco[f] && aco[f].n >= 0) ultimo = aco[f];
      const fuerte = bat[f] && bat[f].i !== kit.h.i && bat[f].i !== kit.a.i;
      const tras = f >= 2 && out[f - 2] && bat[f - 2] && out[f - 2].i === bat[f - 2].i && ultimo;
      if (fuerte) out[f] = bat[f]; else if (aco[f]) out[f] = aco[f]; else if (tras && !(bat[f + 1] && f % 2)) out[f] = { ...ultimo }; else if (bat[f]) out[f] = bat[f];
    }
    return out;
  }

  // ---------- Jingle: una idea corta, una subida o bajada y el remate ----------
  // Todo acaba dentro del tiempo pedido: la nota final se suelta antes de que termine el último compás.
  function hacerJingle() {
    const N = 16 * compases, r = ruedas.A, previos = Array.from({ length: Math.ceil((compases - 1) / 4) + 1 }, () => r).flat().slice(-Math.max(1, compases - 1));
    if (compases >= 3) previos[0] = 0;
    // Dónde cae el remate: en mitad del compás si solo hay uno; si no, al principio del último o tras dos notas de impulso.
    const rem = compases === 1 ? 8 : A.uno([0, 0, 4, 6]), fin = N - 16 + rem, suelta = N - 3;
    ruedas.J = compases === 1 ? [previos[previos.length - 1]] : [...previos, 0];
    patBajo.J = compases === 1 ? "octavas" : patBajo.A; patAcomp.J = patAcomp.A; ritmo.J = ritmo.A;

    // Melodía: el final es la tónica (o su quinta, más abierta, en algún estilo tranquilo) y se llega a ella por pasos.
    const sube = estilo === "terror" || estilo === "melancolico" ? A.si(0.25) : A.si(0.75), R = azar(A.ent(0, 1e9));
    const meta = enRangoGrado(aGrado(grado(7 * Math.round((centro + (sube ? 9 : 2) + E.alto - tonica) / 12), 0)));
    const d = Math.max(0.42, dens), voz = Array(N).fill(null), pon = (f, g, debil) => (voz[f] = { n: nota(enRangoGrado(g), R, debil), i: I.voz });
    const a = motivo(d), b2 = motivo(d); let g = meta + (sube ? -5 : 4);
    for (let k = 0; k < compases - 1; k++) {
      const m = k % 2 ? b2 : a; g = notaAcorde(ruedas.J[k], g);
      m.ini.forEach((f, j) => { g = enRangoGrado(g + m.pasos[j]); if (f % 8 === 0 && j) g = notaAcorde(ruedas.J[k], g); pon(k * 16 + f, g, f % 4); });
    }
    // Impulso: las notas que llevan al remate, grado a grado.
    const impulso = compases === 1 ? A.uno([[0, 2, 4, 6], [0, 3, 6], [0, 4, 6], [0, 2, 4, 5, 6]]) : rem === 0 ? [N - 20, N - 18].map((f) => f - (N - 16)) : rem === 4 ? [0, 2] : [0, 3];
    if (compases > 1 && rem === 0) for (let f = N - 20; f < N - 16; f++) voz[f] = null;
    impulso.forEach((f, j) => { const falta = impulso.length - j; pon(N - 16 + f, meta + (sube ? -falta : falta), 0); });
    for (let f = fin; f < N; f++) voz[f] = null;
    voz[fin] = { n: grado(meta, 0), i: I.voz }; if (sonido !== "pulsado") voz[fin].fx = [["4", estilo === "terror" ? 0x36 : 0x72]];
    voz[suelta] = { n: -1 };

    // Bajo, acordes y batería hasta el remate; ahí, todos a una.
    const b = bajo("J"), ac = acomp("J"), t = conBateria ? bateria("J", false) : Array(N).fill(null);
    for (const p of [b, ac, t]) for (let f = Math.min(fin, compases === 1 ? fin : N - 16); f < N; f++) p[f] = null;
    if (rem && compases > 1) { b[N - 16] = { n: enRango(grado(4, 2), bMin, bMin + 11), i: I.bajo }; ac[N - 16] = { n: enRango(grado(4, 3), gb ? 45 : 42, gb ? 56 : 53), i: I.acorde, fx: [["0", arpDe(4)]] }; }
    const tonicaBaja = enRango(grado(0, 2), bMin, bMin + 11);
    b[fin] = { n: tonicaBaja, i: I.bajo }; b[suelta] = { n: -1 };
    ac[fin] = { n: enRango(grado(0, 3), gb ? 45 : 42, gb ? 56 : 53), i: I.acorde, fx: [["0", estilo === "terror" ? 0x36 : arpDe(0)]] }; ac[suelta] = { n: -1 };
    if (conBateria) {
      if (fin >= 2 && kit.c) { t[fin - 2] = { ...kit.c }; if (A.si(0.5)) t[fin - 1] = { ...kit.c }; }
      t[fin] = { ...(gb ? kit.p : kit.b) };
    }
    return gb ? [voz, ac, b, t] : [voz, b, conBateria ? mezclar(t, ac) : ac];
  }

  // ---------- Forma: frases de dos secciones hasta la duración pedida ----------
  const porSeccion = FILAS * c.velocidad / hz, n = Math.max(1, Math.round((op.segundos || 30) / porSeccion));
  const frases = Math.floor(n / 2), sobra = n % 2;
  const guion = ["A", "A", "B", "A", "C", "B", "A", "A", "B", "B", "C", "A"];
  const forma = Array.from({ length: frases }, (_, k) => (k === frases - 1 && frases > 1 ? "A" : guion[k % guion.length]));
  if (op.segundos > LARGA) {
    // Por actos: presentación, partes nuevas, vuelta del tema principal con lo último que se oyó… «a» es A sin melodía.
    const largo = [];
    for (let acto = 0; largo.length < frases; acto++) {
      const n = Math.ceil(acto / 2);
      if (!acto) largo.push("A", "A", "B", "A", "C", "B", "A", "A");
      else if (acto % 2) largo.push("A" + n, "A" + n, "B" + n, "A" + n, "C" + n, "B" + n, "A" + n, "A" + n);
      else largo.push("a", "A", "B", "A" + n, "B" + n, "C", "A", "A");
    }
    forma.splice(0, frases, ...largo.slice(0, frases)); forma[frases - 1] = "A"; if (frases > 1 && forma[frases - 2] !== "A") forma[frases - 2] = "B";
    forma.forEach((p) => p !== "a" && parteNueva(p));
  }
  const nv = MAQUINAS[maquina].voces, indices = Array.from({ length: nv }, () => new Map());
  c.patrones = Array.from({ length: nv }, () => []); c.orden = [];
  const guardar = (v, p) => { const clave = JSON.stringify(p); if (!indices[v].has(clave)) indices[v].set(clave, c.patrones[v].push(p) - 1); return indices[v].get(clave); };
  const cache = {};
  const pieza = (nombre, f) => (cache[nombre] ||= f());
  const vacia = () => Array(FILAS * 2).fill(null);
  function seccion(pistas, mitad) { c.orden.push(pistas.map((p, v) => guardar(v, p.slice(mitad * FILAS, (mitad + 1) * FILAS)))); }
  function capas(parte, cierra, remate, sinVoz) {
    const v = sinVoz ? vacia() : pieza("m" + parte + cierra, () => melodia(parte, cierra)), b = pieza("b" + parte, () => bajo(parte)), a = pieza("a" + parte, () => acomp(parte));
    const suena = conBateria && papel(parte) !== "C", t = suena ? pieza("t" + parte + remate, () => bateria(parte, remate)) : vacia();
    return gb ? [v, a, b, t] : [v, b, suena ? pieza("x" + parte + remate, () => mezclar(t, a)) : a];
  }
  if (jingle) {
    hacerJingle().forEach((p, v) => (cache[v] = p));
    for (let k = 0; k < compases; k++) c.orden.push(Array.from({ length: nv }, (_, v) => guardar(v, cache[v].slice(k * 16, k * 16 + 16))));
  } else if (!frases) seccion(capas("A", true, false), 1);                            // muy corta: solo la frase final
  else {
    if (sobra) seccion(capas("A", false, false, true), 0);                     // entrada sin melodía
    forma.forEach((nombre, k) => {
      const sinVoz = nombre === "a", parte = sinVoz ? "A" : nombre;
      const ultima = k === frases - 1, cierra = ultima || (papel(parte) === "A" && forma[k + 1] !== parte), p = capas(parte, cierra, conBateria && !ultima && forma[k + 1] !== nombre, sinVoz);
      seccion(p, 0); seccion(p, 1);
    });
  }
  c.bucle = !jingle && sobra && frases ? 1 : 0;
  if (jingle) c.jingle = true;
  c.porVoz = gb ? [I.voz, I.acorde, I.bajo, kit.c.i] : [I.voz, I.bajo, conBateria ? kit.b.i : I.acorde];
  c.modos = gb ? ["notas", "notas", "notas", "bateria"] : ["notas", "notas", conBateria ? "bateria" : "notas"];
  c.titulo = A.uno(E.nombres) + (jingle ? " (jingle)" : "");
  return { cancion: c, estilo, sonido, semilla, tonalidad: `${NOMBRES[tonica]} ${tipo}`, bateria: conBateria, jingle, ppm: Math.round(hz * 60 / (c.velocidad * 4)) };
}
