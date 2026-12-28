// Secuenciador del tracker: lee la canción y, en cada fotograma (50 por segundo en el C64 y el
// Amstrad, 60 en la Game Boy y en el C64 americano), escribe los registros del chip igual que lo
// haría el programa de música de la máquina. No sabe nada de audio: recibe una función
// escribir(registro, valor).
//
// Canción (versión 2):
//   { v: 2, maquina: "sid" | "ay" | "gb", variante, velocidad (fotogramas por fila), swing, groove,
//     filas, instrumentos: [...],
//     patrones: [[pista, pista, …], …]   un juego de patrones por voz; cada pista, `filas` celdas
//     orden: [[p0, p1, p2(, p3)], …]       cada fila del orden dice qué patrón toca cada voz
//     bucle }                              fila del orden a la que se vuelve al acabar
// Celda: { n: nota (0 = Do0 … 95 = Si7) o -1 (cortar), i: instrumento, v: volumen 0-15,
//          fx: [[comando, parámetro], [comando, parámetro]] } — cualquier campo puede faltar.
//
// Comandos de efecto (parámetro de 00 a FF):
//   0xy arpegio (nota, +x, +y)   1xx sube el tono      2xx baja el tono    3xx desliza hasta la nota
//   4xy vibrato (x velocidad, y profundidad)          9xx ancho de pulso (SID) o ciclo de trabajo (Game Boy)
//   Bxx salta a la fila xx del orden   Dxx pasa al siguiente orden, fila xx   Fxx velocidad
//   Gxx corte del filtro (SID)          Kxx corta la nota tras xx fotogramas    Sxx retrasa la nota xx fotogramas
// Los efectos de nota (0, 1, 2, 4, 9) duran hasta la nota siguiente; con parámetro 00 se quitan antes.

export const MAQUINAS = {
  sid: { voces: 3, hz: 50, nombre: "Commodore 64" },
  ay: { voces: 3, hz: 50, nombre: "Amstrad CPC / ZX Spectrum" },
  gb: { voces: 4, hz: 60, nombre: "Game Boy" },
};
export const CODIGO_MAQUINA = { sid: 0, ay: 1, gb: 2 };
export const hzDe = (c) => (c.maquina === "sid" && (c.variante & 2) ? 60 : MAQUINAS[c.maquina].hz);

// Efectos con nombre del modo guiado y el comando que escriben.
export const ACORDES = { mayor: 0x47, menor: 0x37, quinta: 0x70, octava: 0xC0, sus4: 0x57, disminuido: 0x36, septima: 0x4A };
export const VIB_NIVEL = [0, 0x72, 0x74, 0x77];     // 4xy: suave, medio, fuerte
export const DES_NIVEL = [0, 0x03, 0x07, 0x10];     // 3xx: lento, medio, rápido
export const COMANDOS = {
  "0": "Arpegio: la nota, +x y +y semitonos, uno por fotograma",
  "1": "Sube el tono: xx dieciseisavos de semitono por fotograma",
  "2": "Baja el tono: xx dieciseisavos de semitono por fotograma",
  "3": "Desliza hasta la nota sin volver a atacarla: xx es la velocidad",
  "4": "Vibrato: x es la velocidad e y la profundidad (en décimas de semitono)",
  "9": "Ancho del pulso (SID: xx × 16) o ciclo de trabajo (Game Boy: 0-3)",
  "B": "Salta a la fila xx del orden al acabar esta fila",
  "D": "Pasa a la siguiente fila del orden, empezando en la fila xx",
  "F": "Velocidad: xx fotogramas por fila",
  "G": "Corte del filtro del SID (xx × 8)",
  "K": "Corta la nota cuando han pasado xx fotogramas",
  "S": "Retrasa la nota xx fotogramas",
};
const RELOJ_AY = [1000000, 1773400, 2000000];
const RELOJ_SID = 985248;

export const hzNota = (n) => 440 * Math.pow(2, (n - 57) / 12);
export const NOMBRES = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
export const nombreNota = (n) => NOMBRES[((n % 12) + 12) % 12] + Math.floor(n / 12);
export const tieneNota = (c) => !!c && c.n >= 0;
export const esEvento = (c) => !!c && c.n != null;
export const fxDe = (c, cmd) => (c && c.fx ? c.fx.find((f) => f && f[0] === cmd) : null);

function macro(m, f) {
  if (!m || !m.v || !m.v.length) return undefined;
  if (f < m.v.length) return m.v[f];
  const b = m.b == null ? -1 : m.b;
  if (b < 0 || b >= m.v.length) return m.v[m.v.length - 1];
  return m.v[b + ((f - b) % (m.v.length - b))];
}

export function voz() {
  return { activa: false, nota: 0, tono: 0, objetivo: 0, inst: null, vol: 15, f: 0, suelta: -1, nueva: false, pulso: 0, pulsoDir: 1, corte: 0,
    arp: null, vib: null, desliza: 0, porta: 0, duty: null, corta: -1, retraso: null };
}

// Pasa una canción del formato 1 (secciones con todas las voces, efectos con nombre) al 2.
export function migrar(c) {
  if (!c || c.v >= 2) return c;
  const nv = MAQUINAS[c.maquina].voces;
  const aFx = (celda) => {
    if (!celda || !celda.e) return celda;
    const { e, ...resto } = celda, fx = [];
    if (e.arp && ACORDES[e.arp] != null) fx.push(["0", ACORDES[e.arp]]);
    if (e.vib) fx.push(["4", VIB_NIVEL[e.vib] || VIB_NIVEL[2]]);
    if (e.des) fx.push(["3", DES_NIVEL[e.des] || DES_NIVEL[2]]);
    if (fx.length) resto.fx = fx.slice(0, 2);
    return resto;
  };
  c.patrones = Array.from({ length: nv }, (_, v) => c.bloques.map((b) => (b.voces[v] || Array(c.filas).fill(null)).map(aFx)));
  c.orden = c.orden.map((k) => Array(nv).fill(k));
  delete c.bloques;
  c.v = 2;
  return c;
}

export class Secuenciador {
  constructor(escribir) {
    this.escribir = escribir;
    this.cancion = null;
    this.tocando = false;
    this.modo = "cancion";   // "cancion", "bloque" (repite la fila del orden) o "una" (una vez, para exportar)
    this.fin = false;
    this.mascara = 0;        // voces silenciadas (bit por voz)
    this.previas = [];
  }

  cargar(c) {
    migrar(c);
    const cambia = !this.cancion || this.cancion.maquina !== c.maquina || this.cancion.variante !== c.variante;
    this.cancion = c;
    this.m = MAQUINAS[c.maquina];
    if (cambia) this.reiniciar();
    if (this.o >= c.orden.length) this.o = 0;
    return cambia;
  }

  reiniciar() {
    this.v = Array.from({ length: this.m.voces }, voz);
    this.sombra = {};
    this.o = 0; this.fila = 0; this.tick = 0; this.fin = false; this.velFx = null; this.salto = null;
    this.ondaCargada = null;
    const c = this.cancion;
    if (c.maquina === "sid") { this.reg(0x18, 0x0F, true); this.filtroDueño = -1; }
    if (c.maquina === "ay") { this.reg(7, 0x3F, true); for (let i = 8; i < 11; i++) this.reg(i, 0, true); }
    if (c.maquina === "gb") { this.reg(0x16, 0x80, true); this.reg(0x14, 0x77, true); this.reg(0x15, 0xFF, true); this.reg(0x00, 0x00, true); }
  }

  // Escribe un registro (solo si cambia, salvo que se fuerce).
  reg(r, v, forzar) {
    v &= 0xFF;
    if (!forzar && this.sombra[r] === v) return;
    this.sombra[r] = v; this.escribir(r, v);
  }
  // Tras encender el osciloscopio, las copias del chip empiezan en blanco: se repite todo.
  reescribir() { const s = this.sombra; this.sombra = {}; for (const r in s) this.reg(+r, s[r], true); this.ondaCargada = null; }

  tocar(desde, modo) {
    this.modo = modo || "cancion";
    this.o = Math.max(0, Math.min(desde?.o || 0, this.cancion.orden.length - 1));
    this.fila = Math.min(desde?.f || 0, this.cancion.filas - 1); this.tick = 0; this.fin = false;
    this.velFx = null; this.salto = null; this.gFila = 0;
    this.tocando = true;
  }
  parar() {
    this.tocando = false;
    this.v.forEach((x, i) => { if (!this.previas[i]) this.soltarVoz(i, true); });
  }
  silenciar(m) {
    this.mascara = m;
    if (this.cancion?.maquina === "gb") {
      let p = 0xFF; for (let i = 0; i < 4; i++) if (m & (1 << i)) p &= ~(0x11 << i);
      this.reg(0x15, p);
    }
  }

  pistas(o) {
    const c = this.cancion, fila = c.orden[o] || c.orden[0];
    return fila.map((p, v) => (c.patrones[v] && c.patrones[v][p]) || []);
  }
  velocidadFila() {
    const c = this.cancion;
    if (this.velFx) return this.velFx;
    if (c.groove && c.groove.length) return c.groove[(this.gFila || 0) % c.groove.length];
    const s = c.velocidad;
    if (!c.swing) return s;
    return (this.gFila || 0) % 2 === 0 ? s + 1 : Math.max(1, s - 1);
  }

  // Nota tocada a mano (teclado, piano en pantalla o al poner una nota).
  previa(i, n, inst, vol) {
    if (i >= this.v.length) return;
    this.previas[i] = true;
    this.empezar(i, { n, i: inst, v: vol });
  }
  soltarPrevia(i) {
    if (!this.previas[i]) return;
    this.previas[i] = false;
    this.soltarVoz(i);
  }

  // Aplica una celda a su voz: nota, corte, instrumento, volumen y efectos.
  celda(i, celda) {
    const x = this.v[i];
    const fx = celda.fx || [];
    const porta = fx.find((f) => f && f[0] === "3");
    if (celda.n === -1) this.soltarVoz(i);
    else if (celda.n >= 0) this.empezar(i, celda, porta);
    else {
      if (celda.i != null) x.instIdx = celda.i;
      if (celda.v != null) x.vol = celda.v;
    }
    for (const f of fx) {
      if (!f) continue;
      const [cmd, p] = f;
      if (cmd === "0") x.arp = p ? [0, p >> 4, p & 15].filter((d, k) => k < 2 || d || (p & 15)) : null;
      else if (cmd === "1") x.desliza = p / 16;
      else if (cmd === "2") x.desliza = -p / 16;
      else if (cmd === "4") x.vib = p ? { vel: (p >> 4) * 0.1, prof: (p & 15) / 10, ret: 0, f0: x.f } : null;
      else if (cmd === "9") { if (this.cancion.maquina === "gb") x.duty = p & 3; else x.pulsoFx = Math.min(4095, p * 16); }
      else if (cmd === "G") x.corteFx = Math.min(2047, p * 8);
      else if (cmd === "K") x.corta = p;
      else if (cmd === "F" && p) this.velFx = p;
      else if (cmd === "B") this.salto = { o: p, f: 0 };
      else if (cmd === "D") this.salto = { o: null, f: p };
    }
  }

  // Avanza un fotograma.
  paso() {
    const c = this.cancion;
    if (!c) return;
    if (this.tocando && !this.fin) {
      const pistas = this.pistas(this.o);
      const vel = this.velocidadFila();
      if (this.tick === 0) {
        pistas.forEach((pista, i) => {
          if (i >= this.v.length || this.previas[i]) return;
          const celda = pista[this.fila];
          if (!celda) return;
          const retraso = fxDe(celda, "S");
          if (retraso && retraso[1] > 0) this.v[i].retraso = { celda, tick: retraso[1] };
          else this.celda(i, celda);
        });
      } else this.v.forEach((x, i) => { if (x.retraso && x.retraso.tick === this.tick && !this.previas[i]) { this.celda(i, x.retraso.celda); x.retraso = null; } });
      // Reinicio duro del SID: dos fotogramas antes de una nota nueva, puerta cerrada y ADSR a cero,
      // para que la nota siguiente ataque limpia (el truco de los músicos del C64).
      if (c.maquina === "sid" && vel >= 3 && this.tick === vel - 2) {
        const sig = this.siguienteFila();
        if (sig) sig.pistas.forEach((pista, i) => {
          const celda = pista[sig.fila];
          if (!tieneNota(celda) || fxDe(celda, "3") || fxDe(celda, "S") || this.previas[i]) return;
          const inst = c.instrumentos[celda.i ?? this.v[i].instIdx] || this.v[i].inst;
          if (inst && inst.dureza !== false) this.v[i].reinicio = 2;
        });
      }
      this.tick++;
      if (this.tick >= vel) { this.tick = 0; this.v.forEach((x) => (x.retraso = null)); this.avanzarFila(); }
    }
    this.v.forEach((x, i) => this.actualizar(i));
  }

  siguienteFila() {
    const c = this.cancion; let o = this.o, f = this.fila + 1;
    if (this.salto) {
      if (this.salto.o != null) { o = this.salto.o; f = 0; } else { o = this.o + 1; f = this.salto.f; }
      if (o >= c.orden.length) { if (this.modo === "una") return null; o = c.bucle || 0; }
      if (this.modo === "bloque") o = this.o;
    } else if (f >= c.filas) {
      f = 0;
      if (this.modo !== "bloque") { o++; if (o >= c.orden.length) { if (this.modo === "una") return null; o = c.bucle || 0; } }
    }
    return { pistas: this.pistas(o), fila: Math.min(f, c.filas - 1) };
  }

  avanzarFila() {
    const c = this.cancion;
    this.gFila = (this.gFila || 0) + 1;
    if (this.salto) {
      const s = this.salto; this.salto = null;
      if (this.modo === "bloque") { this.fila = s.o != null ? 0 : Math.min(s.f, c.filas - 1); return; }
      if (s.o != null) {
        if (this.modo === "una" && s.o <= this.o) return this.acabar();   // un salto hacia atrás es un bucle: al exportar, se acaba
        this.o = Math.min(s.o, c.orden.length - 1); this.fila = 0;
      } else {
        this.o++; this.fila = Math.min(s.f, c.filas - 1);
        if (this.o >= c.orden.length) { if (this.modo === "una") return this.acabar(); this.o = Math.min(c.bucle || 0, c.orden.length - 1); }
      }
      return;
    }
    this.fila++;
    if (this.fila >= c.filas) {
      this.fila = 0;
      if (this.modo === "bloque") return;
      this.o++;
      if (this.o >= c.orden.length) {
        if (this.modo === "una") return this.acabar();
        this.o = Math.min(c.bucle || 0, c.orden.length - 1);
      }
    }
  }
  acabar() {
    const c = this.cancion;
    this.fin = true; this.o = c.orden.length - 1; this.fila = c.filas - 1;
    this.v.forEach((x, i) => this.soltarVoz(i));
  }

  empezar(i, celda, porta) {
    const c = this.cancion, x = this.v[i];
    const idx = celda.i ?? x.instIdx ?? 0;
    const inst = c.instrumentos[idx];
    if (!inst) return;
    x.vol = celda.v ?? (celda.i != null || !x.activa ? 15 : x.vol);
    x.corta = -1;
    // Deslizar (3xx): la nota no se vuelve a atacar, el tono viaja desde la anterior.
    if (porta && x.activa && x.suelta < 0) {
      if (porta[1]) x.porta = porta[1] / 16;
      if (!x.porta) x.porta = 0.45;
      x.objetivo = celda.n; x.nota = celda.n;
      return;
    }
    x.activa = true; x.nueva = true; x.inst = inst; x.instIdx = idx; x.nota = celda.n; x.tono = celda.n; x.objetivo = celda.n;
    x.f = 0; x.suelta = -1; x.reinicio = 0;
    x.arp = null; x.vib = null; x.desliza = 0; x.duty = null; x.pulsoFx = null; x.corteFx = null;
    x.pulso = inst.pulso ? inst.pulso.ini : 2048; x.pulsoDir = 1;
    x.corte = inst.filtro ? inst.filtro.corte : 0;
  }

  soltarVoz(i, callar) {
    const x = this.v[i];
    if (!x.activa) return;
    if (x.suelta < 0) x.suelta = 0;
    if (callar) x.activa = false;
    const c = this.cancion;
    if (c.maquina === "gb" && (i !== 2)) { const base = [0x00, 0x05, 0x0A, 0x0F][i]; this.reg(base + 2, 0x00, true); x.activa = false; }
    if (c.maquina === "gb" && i === 2) { this.reg(0x0C, 0x00); x.activa = false; }
    if (c.maquina === "ay" && callar) this.reg(8 + i, 0);
    // SID: al callar hay que cerrar la puerta y acortar la envolvente; si no, la nota se queda sonando sin fin.
    if (c.maquina === "sid" && callar) { const b = i * 7; this.reg(b + 5, 0, true); this.reg(b + 6, 0, true); this.reg(b + 4, (this.sombra[b + 4] || 0) & 0xFE, true); }
  }

  // Tono del fotograma, con macros de instrumento y efectos.
  tonoDe(x) {
    const inst = x.inst, f = x.f;
    const t = macro(inst.tono, f);
    let p;
    if (inst.tono && inst.tono.abs) p = t;
    else {
      if (x.tono !== x.objetivo) {
        const vel = x.porta || 0.45;
        x.tono = x.tono < x.objetivo ? Math.min(x.objetivo, x.tono + vel) : Math.max(x.objetivo, x.tono - vel);
      }
      if (x.desliza && !x.nueva) { x.tono = Math.max(0, Math.min(108, x.tono + x.desliza)); x.objetivo = x.tono; }
      p = x.tono + (t || 0);
      if (x.arp) p += x.arp[f % x.arp.length];
      const vib = x.vib || inst.vib;
      const ret = x.vib ? x.vib.f0 : vib?.ret || 0;
      if (vib && f >= ret) p += Math.sin((f - ret) * vib.vel) * vib.prof;
    }
    return p;
  }

  actualizar(i) {
    const c = this.cancion, x = this.v[i];
    if (!x.activa || !x.inst) return;
    if (x.corta >= 0 && x.suelta < 0) { if (x.corta === 0) { x.corta = -1; this.soltarVoz(i, c.maquina !== "sid"); if (!x.activa) return; } else x.corta--; }
    const mudo = (this.mascara >> i) & 1;
    if (c.maquina === "sid") this.sid(i, x, mudo);
    else if (c.maquina === "ay") this.ay(i, x, mudo);
    else this.gb(i, x);
    x.f++; x.nueva = false;
    if (x.suelta >= 0) {
      x.suelta++;
      if (c.maquina === "sid" && x.suelta > 400) x.activa = false;
    }
  }

  // ---------- SID ----------
  sid(i, x, mudo) {
    const inst = x.inst, b = i * 7;
    if (x.reinicio > 0) {
      this.reg(b + 5, 0, true); this.reg(b + 6, 0, true);
      this.reg(b + 4, (this.sombra[b + 4] || 0) & 0xFE);
      x.reinicio--;
      if (x.reinicio === 0) x.activa = false;
      return;
    }
    if (x.nueva) {
      const [ad, sr] = inst.adsr || [0x09, 0x00];
      this.reg(b + 5, ad, true); this.reg(b + 6, sr, true);
      // Filtro: la voz que empieza una nota con instrumento filtrado se queda el filtro.
      if (inst.filtro) this.filtroDueño = i;
      else if (this.filtroDueño === i) this.filtroDueño = -1;
    }
    const p = this.tonoDe(x);
    const fn = Math.max(0, Math.min(65535, Math.round(hzNota(p) * 16777216 / RELOJ_SID)));
    this.reg(b, fn & 0xFF); this.reg(b + 1, fn >> 8);
    if (inst.pulso || x.pulsoFx) {
      const pu = inst.pulso || { vel: 0 };
      if (x.pulsoFx != null) { x.pulso = x.pulsoFx; x.pulsoFx = null; }
      else if (!x.nueva && pu.vel) {
        x.pulso += pu.vel * x.pulsoDir;
        if (x.pulso > (pu.max ?? 3840)) { x.pulso = pu.max ?? 3840; x.pulsoDir = -1; }
        if (x.pulso < (pu.min ?? 256)) { x.pulso = pu.min ?? 256; x.pulsoDir = 1; }
      }
      const pw = Math.round(x.pulso) & 0xFFF;
      this.reg(b + 2, pw & 0xFF); this.reg(b + 3, pw >> 8);
    }
    let onda = macro(inst.onda, x.f) ?? 0x40;
    if (mudo) onda &= 0x0F;
    const puerta = x.suelta < 0 ? 1 : 0;
    // Una nota nueva sobre otra que seguía con la puerta abierta: se cierra y se vuelve a abrir
    // para que la envolvente arranque de nuevo.
    if (x.nueva && ((this.sombra[b + 4] || 0) & 1)) this.reg(b + 4, (this.sombra[b + 4] || 0) & 0xFE, true);
    this.reg(b + 4, (onda & 0xFE) | puerta, x.nueva);
    if (this.filtroDueño === i && inst.filtro) {
      const fl = inst.filtro;
      if (x.corteFx != null) { x.corte = x.corteFx; x.corteFx = null; }
      else if (!x.nueva && fl.vel) x.corte = Math.max(fl.min ?? 0, Math.min(fl.max ?? 2047, x.corte + fl.vel));
      const ct = Math.round(x.corte) & 0x7FF;
      this.reg(0x15, ct & 7); this.reg(0x16, ct >> 3);
      this.reg(0x17, ((fl.reso ?? 8) << 4) | (1 << i));
      const modo = { lp: 0x10, bp: 0x20, hp: 0x40 }[fl.modo] || 0x10;
      this.reg(0x18, modo | 0x0F);
    } else if (this.filtroDueño === -1 && (this.sombra[0x17] & 7)) {
      this.reg(0x17, 0); this.reg(0x18, 0x0F);
    }
  }

  // ---------- AY ----------
  ay(i, x, mudo) {
    const inst = x.inst, c = this.cancion;
    const reloj = RELOJ_AY[c.variante || 0];
    let modo = macro(inst.onda, x.f) ?? 1;
    let vol = macro(inst.vol, x.f) ?? 15;
    if (x.suelta >= 0) {
      const s = inst.suelta || 0;
      vol = s ? Math.round(vol * Math.max(0, 1 - x.suelta / s)) : 0;
      if (vol === 0) x.activa = false;
    }
    vol = Math.round(vol * x.vol / 15);
    if (mudo) vol = 0;
    const p = this.tonoDe(x);
    const hz = hzNota(p);
    const per = Math.max(1, Math.min(4095, Math.round(reloj / (16 * hz))));
    this.reg(i * 2, per & 0xFF); this.reg(i * 2 + 1, per >> 8);
    const ruido = macro(inst.ruido, x.f);
    if (ruido !== undefined && (modo & 2)) this.reg(6, ruido & 31);
    const zumba = modo >= 4;
    const tono = zumba ? modo === 5 : (modo & 1);
    let m = this.sombra[7] ?? 0x3F;
    m = tono ? m & ~(1 << i) : m | (1 << i);
    m = (modo & 2) && !zumba ? m & ~(8 << i) : m | (8 << i);
    this.reg(7, m);
    if (zumba) {
      // Zumbador: la envolvente de hardware en diente de sierra hace de forma de onda.
      const ep = Math.max(1, Math.min(65535, Math.round(reloj / (256 * hz))));
      this.reg(11, ep & 0xFF); this.reg(12, ep >> 8);
      this.reg(8 + i, mudo || x.suelta >= 0 ? 0 : 0x10);
      if (x.nueva) this.reg(13, inst.forma ?? 8, true);
      if (x.suelta >= 0) x.activa = false;
    } else this.reg(8 + i, vol);
  }

  // ---------- Game Boy ----------
  gb(i, x) {
    const inst = x.inst;
    if (i === 2) return this.gbOnda(x);
    const p = this.tonoDe(x);
    const base = [0x00, 0x05, 0x0A, 0x0F][i];
    if (i === 3) {
      // Ruido: el instrumento manda (NR43 por fotograma); la nota no cambia el tono.
      const nr43 = macro(inst.ruido, x.f) ?? 0x40;
      if (x.nueva) {
        const [v, d, r] = inst.env || [12, 0, 2];
        this.reg(0x11, ((Math.round(v * x.vol / 15) & 15) << 4) | (d ? 8 : 0) | (r & 7), true);
        this.reg(0x12, nr43, true);
        this.reg(0x13, 0x80, true);
      } else this.reg(0x12, nr43);
      return;
    }
    const hz = hzNota(p);
    const per = Math.max(0, Math.min(2047, Math.round(2048 - 131072 / hz)));
    const duty = x.duty ?? macro(inst.onda, x.f) ?? 2;
    this.reg(base + 1, (duty & 3) << 6);
    if (x.nueva) {
      if (i === 0) this.reg(0x00, 0x00, true);
      const [v, d, r] = inst.env || [12, 0, 0];
      this.reg(base + 2, ((Math.round(v * x.vol / 15) & 15) << 4) | (d ? 8 : 0) | (r & 7), true);
      this.reg(base + 3, per & 0xFF, true);
      this.reg(base + 4, 0x80 | (per >> 8), true);
    } else {
      this.reg(base + 3, per & 0xFF);
      this.reg(base + 4, per >> 8);
    }
  }

  gbOnda(x) {
    const inst = x.inst;
    if (x.nueva) {
      const ond = inst.ondaGB || TRIANGULO;
      const clave = ond.join(",");
      if (this.ondaCargada !== clave) {
        this.reg(0x0A, 0x00, true);
        for (let k = 0; k < 16; k++) this.reg(0x20 + k, ((ond[k * 2] & 15) << 4) | (ond[k * 2 + 1] & 15), true);
        this.ondaCargada = clave;
      }
      this.reg(0x0A, 0x80, true);
    }
    let vol = macro(inst.vol, x.f) ?? 15;
    vol = Math.round(vol * x.vol / 15);
    if (x.suelta >= 0) { vol = 0; x.activa = false; }
    // La voz de onda solo tiene cuatro niveles: 100 %, 50 %, 25 % y silencio.
    const nivel = vol >= 12 ? 1 : vol >= 6 ? 2 : vol >= 2 ? 3 : 0;
    this.reg(0x0C, nivel << 5);
    const p = this.tonoDe(x);
    const per = Math.max(0, Math.min(2047, Math.round(2048 - 65536 / hzNota(p))));
    if (x.nueva) { this.reg(0x0D, per & 0xFF, true); this.reg(0x0E, 0x80 | (per >> 8), true); }
    else { this.reg(0x0D, per & 0xFF); this.reg(0x0E, per >> 8); }
  }
}

export const TRIANGULO = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

// Duración de la canción en segundos (una vuelta al orden, sin contar saltos ni cambios de velocidad).
export function duracion(c) {
  migrar(c);
  const hz = hzDe(c);
  let fot = 0;
  for (let f = 0; f < c.filas; f++) {
    fot += c.groove && c.groove.length ? c.groove[f % c.groove.length] : c.swing ? (f % 2 === 0 ? c.velocidad + 1 : Math.max(1, c.velocidad - 1)) : c.velocidad;
  }
  return fot * c.orden.length / hz;
}
