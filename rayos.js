// «¿Cómo está hecho?»: mira los registros del chip de los últimos fotogramas (1/50 s cada uno)
// y cuenta con palabras qué hace cada voz: si es bajo, melodía o batería, qué onda usa y qué
// trucos suenan (arpegios, vibrato, deslizamientos, pulso que cambia, filtro, zumbador…).
// Es una estimación a partir de lo que se oye en ese momento, no una lectura de la partitura.

const LETRAS = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
const nombre = (n) => LETRAS[((n % 12) + 12) % 12] + Math.floor(n / 12);
const notaHz = (hz) => (hz > 0 ? 12 * Math.log2(hz / 440) + 57 : null);
const GUIA = "guia-componer.html";
const ACORDE = { "0,4,7": "mayor", "0,3,7": "menor", "0,7": "de quinta", "0,5": "de quinta", "0,12": "de octava", "0,3,6": "disminuido", "0,4,8": "aumentado", "0,5,7": "suspendido", "0,4,7,10": "de séptima", "0,3,7,10": "menor de séptima" };

// Rasgos de una voz a partir de una serie de fotogramas: [{ suena, nota (con decimales), onda, pw, ruido, filtro, corte, env }]
function rasgos(fs) {
  const t = { suena: 0, ruido: 0, melod: [], cambios: 0, saltos: 0, pwCambia: 0, pulso: 0, filtro: 0, corteCambia: 0, vib: false, desliza: false, ondas: {}, zumbador: 0, volCae: 0, anillo: 0, sincro: 0 };
  let prev = null, dirs = 0, ultDir = 0, racha = 0, acum = 0;
  for (const f of fs) {
    if (!f.suena) { prev = null; continue; }
    t.suena++;
    if (f.ruido) t.ruido++;
    if (f.onda) t.ondas[f.onda] = (t.ondas[f.onda] || 0) + 1;
    if (f.zumbador) t.zumbador++;
    if (f.anillo) t.anillo++;
    if (f.sincro) t.sincro++;
    if (f.filtro) t.filtro++;
    if (f.pulso) t.pulso++;
    if (f.nota != null && !f.ruidoSolo) t.melod.push(f.nota);
    if (prev) {
      if (f.pulso && prev.pulso && f.pw !== prev.pw) t.pwCambia++;
      if (f.filtro && prev.filtro && f.corte !== prev.corte) t.corteCambia++;
      if (f.vol != null && prev.vol != null && f.vol < prev.vol) t.volCae++;
      if (f.nota != null && prev.nota != null && !f.ruidoSolo && !prev.ruidoSolo) {
        const d = f.nota - prev.nota;
        if (Math.abs(Math.round(f.nota) - Math.round(prev.nota)) >= 2) t.saltos++;
        if (Math.abs(d) > 0.02 && Math.abs(d) < 0.9) {
          const dir = Math.sign(d);
          if (dir !== ultDir) { dirs++; ultDir = dir; racha = 0; acum = 0; }
          racha++; acum += Math.abs(d);
          if (racha >= 5 && acum >= 1.5) t.desliza = true;
        }
        t.cambios++;
      }
    }
    prev = f;
  }
  t.vib = dirs >= 6 && !t.desliza;
  return t;
}

function acordeDe(fs) {
  // Notas distintas que se repiten en ciclos cortos: ventana de 6 fotogramas con más variedad.
  let mejor = null;
  for (let i = 0; i + 6 <= fs.length; i++) {
    const ns = [...new Set(fs.slice(i, i + 6).filter((f) => f.suena && f.nota != null && !f.ruidoSolo).map((f) => Math.round(f.nota)))].sort((a, b) => a - b);
    if (ns.length >= 2 && (!mejor || ns.length > mejor.length)) mejor = ns;
  }
  if (!mejor) return null;
  const base = mejor[0], k = [...new Set(mejor.map((n) => n - base))].join(",");
  return { base, tipo: ACORDE[k] || null };
}

function frase(nombreVoz, fs) {
  const t = rasgos(fs), n = fs.length || 1;
  if (t.suena < n * 0.12) return { html: `<b>${nombreVoz}</b> · en silencio ahora mismo.`, tec: [] };
  const tec = [], partes = [];
  const ruidoMucho = t.ruido > t.suena * 0.15, melodica = t.melod.length > t.suena * 0.3;
  const arpegio = t.saltos > t.cambios * 0.35 && t.melod.length > 8;
  const med = t.melod.length ? [...t.melod].sort((a, b) => a - b)[Math.floor(t.melod.length / 2)] : null;
  const lo = t.melod.length ? Math.round(Math.min(...t.melod)) : null, hi = t.melod.length ? Math.round(Math.max(...t.melod)) : null;
  let rol;
  if (ruidoMucho && melodica && !arpegio) { rol = "batería y notas en la misma voz"; tec.push(["multiplexar", "batería y notas en una voz"]); }
  else if (ruidoMucho && arpegio) { rol = "batería y acordes en la misma voz"; tec.push(["multiplexar", "batería y notas en una voz"]); }
  else if (ruidoMucho) { rol = "batería"; tec.push(["bateria", "batería con ruido"]); }
  else if (arpegio) rol = "acordes en arpegio";
  else if (t.zumbador > t.suena * 0.4) rol = "bajo zumbador";
  else if (med != null && med < 46) rol = "bajo";
  else if (med != null && med >= 62) rol = "melodía";
  else rol = "acompañamiento";
  if (melodica && lo != null) partes.push(lo === hi ? `en ${nombre(lo)}` : `de ${nombre(lo)} a ${nombre(hi)}`);
  if (arpegio) {
    const a = acordeDe(fs);
    if (a && a.tipo === "de octava") {
      // Saltar de octava muy deprisa no es un acorde: es el bajo «que rebota» típico del C64.
      if (rol === "acordes en arpegio") rol = med != null && med < 50 ? "bajo" : "acompañamiento";
      partes.push("salta de octava a toda velocidad");
      tec.push(["bajos", "bajos que saltan de octava"]);
    } else {
      partes.push(a && a.tipo ? `acorde ${a.tipo} de ${LETRAS[((a.base % 12) + 12) % 12]} tocado a toda velocidad, nota a nota` : "notas de un acorde tocadas a toda velocidad");
      tec.push(["arpegios", "arpegios"]);
    }
  }
  const ondas = Object.entries(t.ondas).sort((a, b) => b[1] - a[1]).map(([o]) => o).filter((o) => o !== "ruido");
  if (ondas.length) partes.push("onda " + ondas.slice(0, 2).join(" y "));
  if (t.zumbador > t.suena * 0.4) { partes.push("la envolvente del chip hace de onda"); tec.push(["zumbador", "el zumbador"]); }
  if (t.pwCambia > t.pulso * 0.4 && t.pulso > 8) { partes.push("el pulso cambia de anchura mientras suena"); tec.push(["pwm", "pulso que cambia"]); }
  if (t.filtro > t.suena * 0.3) { partes.push(t.corteCambia > t.filtro * 0.3 ? "pasa por el filtro, que se abre y se cierra" : "pasa por el filtro"); tec.push(["filtro", "el filtro"]); }
  if (t.vib && !arpegio) { partes.push("con vibrato"); tec.push(["vibrato", "vibrato"]); }
  if (t.desliza && !arpegio) { partes.push("con notas que se deslizan"); tec.push(["deslizar", "deslizamientos"]); }
  if (t.volCae > t.suena * 0.25 && !t.zumbador) partes.push("el volumen cae en cada nota");
  if (t.anillo > t.suena * 0.3) partes.push("modulación en anillo (sonido de campana)");
  if (t.sincro > t.suena * 0.3) partes.push("sincronía entre voces");
  return { html: `<b>${nombreVoz}</b> · ${rol}${partes.length ? ": " + partes.join(", ") : ""}.`, tec };
}

// SID: 25 registros por fotograma.
function voceSid(F, v) {
  let sinPuerta = 99;   // fotogramas desde que se soltó la nota: sigue sonando un rato (relajación)
  return F.map((r) => {
    const f = r[v * 7] | (r[v * 7 + 1] << 8), ctrl = r[v * 7 + 4], ondaB = ctrl & 0xF0;
    sinPuerta = ctrl & 1 ? 0 : sinPuerta + 1;
    const onda = ondaB & 0x80 && !(ondaB & 0x70) ? "ruido" : ondaB & 0x40 ? "de pulso" : ondaB & 0x20 ? "de sierra" : ondaB & 0x10 ? "triangular" : null;
    return {
      suena: !!ondaB && sinPuerta < 6, nota: notaHz(f * 985248 / 16777216), onda, ruido: !!(ondaB & 0x80), ruidoSolo: ondaB === 0x80,
      pulso: !!(ondaB & 0x40), pw: r[v * 7 + 2] | ((r[v * 7 + 3] & 15) << 8),
      filtro: !!(r[0x17] & (1 << v)), corte: (r[0x15] & 7) | (r[0x16] << 3), anillo: !!(ctrl & 4) && !!(ondaB & 0x10), sincro: !!(ctrl & 2),
    };
  });
}
// AY (Amstrad CPC): 14 registros por fotograma, reloj de 1 MHz.
function voceAy(F, v) {
  return F.map((r) => {
    const per = r[v * 2] | ((r[v * 2 + 1] & 15) << 8), vol = r[8 + v] & 15, env = !!(r[8 + v] & 16);
    const tono = !((r[7] >> v) & 1), ruido = !((r[7] >> (v + 3)) & 1), ep = r[11] | (r[12] << 8);
    const zumbador = env && ep > 0 && ep < 1200 && [8, 10, 12, 14].includes(r[13] & 15);
    const nota = zumbador && !tono ? notaHz(1e6 / (256 * ep)) : tono && per ? notaHz(1e6 / (16 * per)) : null;
    return { suena: (env || vol > 0) && (tono || ruido || zumbador), nota, onda: tono ? "cuadrada" : null, ruido, ruidoSolo: ruido && !tono && !zumbador, vol: env ? null : vol, zumbador };
  });
}

// Explica qué pasa. tipo: "sid", "cpc" o "mia" (canción de Componer, que ya trae su descripción).
export function explicar(F, tipo, nombresVoz) {
  if (!F || F.length < 10) return "<p>Escuchando… Dale unos segundos de música.</p>";
  let lineas;
  if (tipo === "mia") {
    lineas = F[F.length - 1].voces.map((_, v) => {
      const fs = F.map((x) => x.voces[v]), ins = [...new Set(fs.filter((x) => x.suena && x.inst).map((x) => x.inst))];
      const ns = fs.filter((x) => x.suena && x.nota != null && !x.bateria).map((x) => x.nota);
      const nv = fs[fs.length - 1].voz;
      if (!fs.some((x) => x.suena)) return { html: `<b>${nv}</b> · en silencio ahora mismo.`, tec: [] };
      const tec = [], partes = [];
      if (ins.length) partes.push((ins.length > 1 ? "instrumentos " : "instrumento ") + ins.map((x) => "«" + x + "»").join(", "));
      if (ns.length) { const lo = Math.min(...ns), hi = Math.max(...ns); partes.push(lo === hi ? "en " + nombre(lo) : `de ${nombre(lo)} a ${nombre(hi)}`); }
      if (fs.some((x) => x.suena && x.arp)) { partes.push("con arpegio"); tec.push(["arpegios", "arpegios"]); }
      if (fs.some((x) => x.suena && x.vib)) { partes.push("con vibrato"); tec.push(["vibrato", "vibrato"]); }
      if (fs.some((x) => x.suena && x.desliza)) { partes.push("con deslizamientos"); tec.push(["deslizar", "deslizamientos"]); }
      if (fs.some((x) => x.suena && x.bateria)) tec.push(["bateria", "batería"]);
      return { html: `<b>${nv}</b> · ${partes.join(", ")}.`, tec };
    });
  } else {
    const n = tipo === "cpc" ? 3 : 3;
    lineas = Array.from({ length: n }, (_, v) => frase(nombresVoz[v], tipo === "cpc" ? voceAy(F, v) : voceSid(F, v)));
  }
  const tec = new Map(); lineas.forEach((l) => l.tec.forEach(([id, t]) => tec.set(id, t)));
  return lineas.map((l) => `<p>${l.html}</p>`).join("")
    + (tec.size ? `<p class="tecnicas">Para hacerlo tú, en la guía de Componer: ${[...tec].map(([id, t]) => `<a href="${GUIA}#${id}" target="_blank" rel="noopener">${t}</a>`).join(" · ")}.</p>` : "")
    + `<p class="tecnicas">Es una lectura de lo que suena en este momento: cambia a medida que avanza el tema.</p>`;
}
