// Modo tracker de «Componer»: la canción vista como en GoatTracker, FamiTracker o LSDj.
// Rejilla de filas por voz (nota, instrumento, volumen y dos efectos), orden con un patrón por voz,
// selección por bloques, editor de tablas de instrumento, groove y PAL/NTSC.
// Trabaja sobre la misma canción que el modo guiado (app.C), así que se puede pasar de uno a otro.
import { MAQUINAS, COMANDOS, tieneNota, esEvento, hzDe } from "./tracker/secuenciador.js";
import { VOCES, FABRICA, sirveParaVoz, copia, SIERRA_GB, SENO_GB, CUADRADA_GB } from "./tracker/instrumentos.js";
import { TRIANGULO } from "./tracker/secuenciador.js";

const LETRAS = ["C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"];
const notaTxt = (n) => LETRAS[n % 12] + Math.floor(n / 12);
const hex = (v, d = 2) => v.toString(16).toUpperCase().padStart(d, "0");
const RH = 18, FUENTE = "14px ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const TECLADO = { z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11, ",": 12, l: 13, ".": 14, "ñ": 15, "-": 16,
  q: 12, 2: 13, w: 14, 3: 15, e: 16, r: 17, 5: 18, t: 19, 6: 20, y: 21, 7: 22, u: 23, i: 24, 9: 25, o: 26, 0: 27, p: 28 };
const CORTE = new Set(["1", "º", "<", "\\", "`", "ª", ">"]);
const CMDS = Object.keys(COMANDOS);

export function iniciarTracker(app) {
  const { el, $ } = app;
  let cur = { f: 0, c: 0, s: 0 };           // fila, canal y subcolumna del cursor
  let selIni = null, selFin = null;          // selección (fila y canal)
  let portapapeles = null;
  let octava = 4, paso = 1, editar = true, instActual = 0;
  let cw = 8.4, pulsadas = new Map();

  const C = () => app.C;
  const nv = () => MAQUINAS[C().maquina].voces;
  const filaOrden = () => C().orden[app.ordenSel] || C().orden[0];
  const pista = (c) => C().patrones[c][filaOrden()[c]];
  const conVol = () => C().maquina !== "sid";

  // Subcolumnas de cada voz: nota, instrumento (2 cifras), volumen (no en el SID) y dos efectos (comando y 2 cifras).
  function subs() {
    const out = [{ campo: "n", x: 0, w: 3 }, { campo: "i", nib: 1, x: 4, w: 1 }, { campo: "i", nib: 0, x: 5, w: 1 }];
    let x = 7;
    if (conVol()) { out.push({ campo: "v", x, w: 1 }); x += 2; }
    for (let k = 0; k < 2; k++) { out.push({ campo: "fx", k, parte: "cmd", x, w: 1 }, { campo: "fx", k, parte: "hi", x: x + 1, w: 1 }, { campo: "fx", k, parte: "lo", x: x + 2, w: 1 }); x += 4; }
    return { lista: out, ancho: x - 1 };
  }
  const anchoVoz = () => (subs().ancho + 2) * cw;
  const gutter = () => 4 * cw;

  // ---------- Estructura de la vista ----------
  const raiz = el("div", { id: "trk" });
  raiz.innerHTML = `
    <div class="trk-izq">
      <h2>Orden</h2>
      <div class="trk-orden" id="trk-orden"></div>
      <div class="trk-patron" id="trk-patron"></div>
      <div class="trk-botones">
        <button class="btn peq" data-o="insertar" title="Repite esta fila del orden justo debajo (mismos patrones)">Repetir</button>
        <button class="btn peq" data-o="copia" title="Añade debajo una fila con copias nuevas de sus patrones">Copia nueva</button>
        <button class="btn peq" data-o="nueva" title="Añade debajo una fila con patrones vacíos">Vacía</button>
        <button class="btn peq" data-o="arriba" title="Subir">↑</button>
        <button class="btn peq" data-o="abajo" title="Bajar">↓</button>
        <button class="btn peq" data-o="bucle" title="Al acabar la canción vuelve a esta fila">Volver aquí</button>
        <button class="btn peq" data-o="quitar" title="Quita esta fila del orden">Quitar</button>
      </div>
      <h2>Canción</h2>
      <label class="ctl2" title="Velocidades que se alternan fila a fila, como en LSDj. Vacío: se usan Velocidad y Swing">Groove <input type="text" id="trk-groove" placeholder="p. ej. 7 5" spellcheck="false"></label>
      <label class="ctl2" id="trk-hz-caja" title="Ritmo del programa de música: 50 veces por segundo en Europa (PAL) y 60 en América (NTSC)">Frecuencia <select id="trk-hz"><option value="0">PAL · 50 Hz</option><option value="2">NTSC · 60 Hz</option></select></label>
    </div>
    <div class="trk-centro">
      <div class="trk-barra">
        <button class="btn peq" id="trk-oct-menos" title="Octava más grave (− del teclado numérico)">−</button><b id="trk-oct">Octava 4</b><button class="btn peq" id="trk-oct-mas" title="Octava más aguda (+ del teclado numérico)">+</button>
        <label class="chk" title="Filas que baja el cursor al escribir">Paso <select id="trk-paso"></select></label>
        <label class="chk" title="Si está apagado, las teclas solo hacen sonar las notas"><input type="checkbox" id="trk-editar" checked> Escribir</label>
        <span class="sep"></span>
        <button class="btn peq" data-h="copiar" title="Ctrl+C">Copiar</button><button class="btn peq" data-h="cortar" title="Ctrl+X">Cortar</button><button class="btn peq" data-h="pegar" title="Ctrl+V">Pegar</button>
        <button class="btn peq" data-h="-12" title="Una octava abajo (Ctrl+Mayús+↓)">−12</button><button class="btn peq" data-h="-1" title="Un semitono abajo (Ctrl+↓)">−1</button><button class="btn peq" data-h="1" title="Un semitono arriba (Ctrl+↑)">+1</button><button class="btn peq" data-h="12" title="Una octava arriba (Ctrl+Mayús+↑)">+12</button>
        <button class="btn peq" data-h="interpolar" title="Rellena volumen y efectos en línea recta entre la primera y la última fila">Interpolar</button>
        <button class="btn peq" data-h="invertir" title="Da la vuelta a la selección">Invertir</button>
        <label class="chk" title="Multiplica el volumen de las notas elegidas">Volumen <select id="trk-escala"><option value="">%</option><option>25</option><option>50</option><option>75</option><option>125</option><option>150</option><option>200</option></select></label>
        <button class="btn peq" id="trk-ayuda-fx" title="Qué hace cada comando de efecto">Comandos</button>
      </div>
      <div class="trk-rejilla" id="trk-scroll">
        <div class="trk-cab" id="trk-cab"></div>
        <canvas id="trk-c" tabindex="0"></canvas>
      </div>
      <div class="trk-estado" id="trk-estado"></div>
    </div>
    <div class="trk-der">
      <h2>Instrumentos</h2>
      <div id="trk-insts"></div>
      <div class="trk-botones">
        <button class="btn peq" id="trk-tablas">Editar tablas</button>
        <button class="btn peq" id="trk-sencillo">Ajuste sencillo</button>
        <button class="btn peq" id="trk-nuevo">Nuevo</button>
        <button class="btn peq" id="trk-borrar-inst">Borrar</button>
      </div>
    </div>`;
  $("#area").append(raiz);
  const cv = raiz.querySelector("#trk-c"), scroll = raiz.querySelector("#trk-scroll");
  for (let k = 0; k <= 16; k++) raiz.querySelector("#trk-paso").append(el("option", { value: k, selected: k === 1 }, String(k)));

  // ---------- Dibujo ----------
  function medir() { const g = cv.getContext("2d"); g.font = FUENTE; cw = g.measureText("0").width; }
  function pintar() {
    if (!activo()) return;
    medir();
    if (cur.c >= nv()) cur.c = 0;
    if (cur.f >= C().filas) cur.f = C().filas - 1;
    const sb = subs().lista; if (cur.s >= sb.length) cur.s = 0;
    pintarOrden(); pintarPatron(); pintarCab(); pintarRejilla(); pintarInsts(); pintarEstado(); pintarAjustes();
  }
  function pintarCab() {
    const cab = raiz.querySelector("#trk-cab"); cab.innerHTML = "";
    cab.style.paddingLeft = gutter() + "px";
    const m = app.mascara();
    VOCES[C().maquina].forEach((nombre, c) => {
      const muda = (m >> c) & 1;
      cab.append(el("div", { class: "trk-voz" + (c === cur.c ? " on" : ""), style: `width:${anchoVoz()}px` },
        el("b", {}, nombre), el("span", { class: "suave" }, " P" + hex(filaOrden()[c])),
        el("button", { class: "trk-m" + (muda ? " on" : ""), title: "Silenciar", onclick: () => { app.silenciar(m ^ (1 << c)); } }, "M"),
        el("button", { class: "trk-m", title: "Oír solo esta voz", onclick: () => { const solo = ((1 << nv()) - 1) & ~(1 << c); app.silenciar(m === solo ? 0 : solo); } }, "S")));
    });
  }
  function seleccion() {
    if (!selIni || !selFin) return null;
    return { f0: Math.min(selIni.f, selFin.f), f1: Math.max(selIni.f, selFin.f), c0: Math.min(selIni.c, selFin.c), c1: Math.max(selIni.c, selFin.c) };
  }
  function pintarRejilla() {
    const F = C().filas, W = anchoVoz(), G = gutter();
    const w = G + W * nv(), h = F * RH;
    const g = app.lienzo(cv, w, h);
    g.font = FUENTE; g.textBaseline = "middle";
    const sel = seleccion(), sb = subs().lista;
    const sonando = app.pos.tocando && app.pos.o === app.ordenSel ? app.pos.f : -1;
    for (let f = 0; f < F; f++) {
      const y = f * RH;
      g.fillStyle = f === sonando ? "#2f4a6a" : f === cur.f ? "#2b2766" : f % 16 === 0 ? "#221f52" : f % 4 === 0 ? "#1c1947" : "#14112f";
      g.fillRect(0, y, w, RH);
      g.fillStyle = f % 4 === 0 ? "#ecebff" : "#6f6bb0";
      g.fillText(String(f).padStart(2, "0"), cw * 0.8, y + RH / 2 + 1);
    }
    if (sel) { g.fillStyle = "rgba(143,134,255,.28)"; g.fillRect(G + sel.c0 * W, sel.f0 * RH, (sel.c1 - sel.c0 + 1) * W, (sel.f1 - sel.f0 + 1) * RH); }
    for (let c = 0; c < nv(); c++) {
      const x0 = G + c * W + cw;
      const p = pista(c);
      g.fillStyle = "#3a3678"; g.fillRect(G + c * W, 0, 1, h);
      for (let f = 0; f < F; f++) {
        const celda = p[f], y = f * RH + RH / 2 + 1;
        const t = (txt, x, color) => { g.fillStyle = color; g.fillText(txt, x0 + x * cw, y); };
        if (tieneNota(celda)) t(notaTxt(celda.n), 0, "#ecebff"); else if (celda && celda.n === -1) t("===", 0, "#ff7a90"); else t("···", 0, "#55519c");
        if (celda && celda.i != null) t(hex(celda.i), 4, app.color(celda.i)); else t("··", 4, "#55519c");
        let x = 7;
        if (conVol()) { if (celda && celda.v != null) t(hex(celda.v, 1), x, "#b6f2ff"); else t("·", x, "#55519c"); x += 2; }
        for (let k = 0; k < 2; k++) {
          const fx = celda && celda.fx && celda.fx[k];
          if (fx) t(fx[0] + hex(fx[1]), x, "#ffd166"); else t("···", x, "#55519c");
          x += 4;
        }
      }
    }
    // Cursor
    const s = sb[cur.s];
    g.strokeStyle = "#b6f2ff"; g.lineWidth = 1.5;
    g.strokeRect(G + cur.c * W + cw + s.x * cw - 1, cur.f * RH + 1, s.w * cw + 2, RH - 2);
  }
  function pintarCabezal() {
    if (!activo()) return;
    pintarRejilla(); pintarOrden();
    if (app.pos.tocando && app.pos.o === app.ordenSel && $("#seguir").checked) {
      const y = app.pos.f * RH;
      if (y < scroll.scrollTop + 30 || y > scroll.scrollTop + scroll.clientHeight - 60) scroll.scrollTop = Math.max(0, y - scroll.clientHeight / 2);
    }
  }
  function pintarOrden() {
    const cont = raiz.querySelector("#trk-orden"); cont.innerHTML = "";
    const letras = app.letras();
    const t = el("table");
    t.append(el("tr", {}, el("th", {}, ""), el("th", {}, ""), ...VOCES[C().maquina].map((n) => el("th", { title: n }, n.replace("Voz ", "V").replace("Canal ", "").replace("Pulso ", "P").replace("Onda", "O").replace("Ruido", "R")))));
    C().orden.forEach((fila, o) => {
      const tr = el("tr", { class: (o === app.ordenSel ? "on" : "") + (app.pos.tocando && app.pos.o === o ? " sonando" : "") });
      tr.append(el("td", { class: "suave" }, hex(o)), el("td", { class: "letra" }, letras[o] + ((C().bucle || 0) === o ? "↻" : "")));
      fila.forEach((p, c) => tr.append(el("td", { class: "pat" + (o === app.ordenSel && c === cur.c ? " cur" : ""), onclick: () => { app.ordenSel = o; cur.c = c; pintar(); } }, hex(p))));
      t.append(tr);
    });
    cont.append(t);
  }
  function pintarPatron() {
    const cont = raiz.querySelector("#trk-patron"); cont.innerHTML = "";
    const p = filaOrden()[cur.c], total = C().patrones[cur.c].length;
    const usos = C().orden.filter((t) => t[cur.c] === p).length;
    cont.append(el("div", { class: "suave", style: "font-size:12px" }, `${VOCES[C().maquina][cur.c]}, fila ${hex(app.ordenSel)} del orden:`),
      el("div", { class: "trk-botones" },
        el("button", { class: "btn peq", title: "Patrón anterior", onclick: () => cambiarPatron(p - 1) }, "−"),
        el("b", { style: "font-family:var(--mono);font-size:16px" }, "P" + hex(p)),
        el("button", { class: "btn peq", title: "Patrón siguiente (al pasar del último se crea uno vacío)", onclick: () => cambiarPatron(p + 1) }, "+"),
        el("button", { class: "btn peq", title: "Usa aquí una copia de este patrón, para cambiarlo sin tocar las otras filas del orden", onclick: () => clonarPatron() }, "Copia aquí")),
      el("div", { class: "suave", style: "font-size:12px" }, usos > 1 ? `Suena en ${usos} filas del orden: si lo cambias, cambia en todas.` : `${total} patrones en esta voz.`));
  }
  function cambiarPatron(p) {
    if (p < 0) return;
    app.apuntar();
    if (p >= C().patrones[cur.c].length) { C().patrones[cur.c].push(app.vacia()); p = C().patrones[cur.c].length - 1; }
    filaOrden()[cur.c] = p;
    app.cambio();
  }
  function clonarPatron() {
    app.apuntar();
    const p = filaOrden()[cur.c];
    filaOrden()[cur.c] = C().patrones[cur.c].push(copia(C().patrones[cur.c][p])) - 1;
    app.cambio();
  }
  function accionOrden(a) {
    const c = C(), o = app.ordenSel, t = filaOrden();
    app.apuntar();
    if (a === "insertar") { c.orden.splice(o + 1, 0, [...t]); app.ordenSel = o + 1; }
    else if (a === "copia") { c.orden.splice(o + 1, 0, t.map((p, v) => c.patrones[v].push(copia(c.patrones[v][p])) - 1)); app.ordenSel = o + 1; }
    else if (a === "nueva") { c.orden.splice(o + 1, 0, t.map((_, v) => c.patrones[v].push(app.vacia()) - 1)); app.ordenSel = o + 1; }
    else if (a === "arriba" && o > 0) { [c.orden[o - 1], c.orden[o]] = [c.orden[o], c.orden[o - 1]]; app.ordenSel = o - 1; }
    else if (a === "abajo" && o < c.orden.length - 1) { [c.orden[o + 1], c.orden[o]] = [c.orden[o], c.orden[o + 1]]; app.ordenSel = o + 1; }
    else if (a === "bucle") c.bucle = o;
    else if (a === "quitar") {
      if (c.orden.length < 2) { app.historia().pop(); return app.aviso("La canción necesita al menos una fila en el orden."); }
      c.orden.splice(o, 1);
      if ((c.bucle || 0) >= c.orden.length || (c.bucle || 0) > o) c.bucle = Math.max(0, (c.bucle || 0) - 1);
      app.limpiarPatrones(); app.ordenSel = Math.min(o, c.orden.length - 1);
    } else { app.historia().pop(); return; }
    app.cambio();
  }
  raiz.querySelectorAll("[data-o]").forEach((b) => (b.onclick = () => accionOrden(b.dataset.o)));

  function pintarInsts() {
    const cont = raiz.querySelector("#trk-insts"); cont.innerHTML = "";
    if (instActual >= C().instrumentos.length) instActual = 0;
    C().instrumentos.forEach((x, i) => {
      const canal = C().maquina === "gb" ? { pulso: "pulso", onda: "onda", ruido: "ruido" }[x.canal || "pulso"] : "";
      const sirve = sirveParaVoz(C().maquina, x, cur.c);
      cont.append(el("div", { class: "inst" + (i === instActual ? " on" : ""), style: sirve ? "" : "opacity:.45", title: (x.desc || "") + (sirve ? "" : " (esta voz no puede tocarlo)"), onclick: (e) => { if (e.target.closest(".oir")) return; instActual = i; pintarInsts(); pintarEstado(); } },
        el("i", { style: `background:${app.color(i)}` }),
        el("span", {}, el("b", { style: "font-family:var(--mono)" }, hex(i)), " " + x.nombre + (canal ? ` · ${canal}` : "")),
        el("button", { class: "oir", title: "Escuchar", onclick: () => app.oirUn(cur.c, x.tipo === "bateria" ? x.nota : octava * 12, i, 15, 450) }, "▶")));
    });
  }
  function pintarAjustes() {
    const g = raiz.querySelector("#trk-groove");
    if (document.activeElement !== g) g.value = (C().groove || []).join(" ");
    raiz.querySelector("#trk-hz-caja").hidden = C().maquina !== "sid";
    raiz.querySelector("#trk-hz").value = (C().variante & 2) ? "2" : "0";
    raiz.querySelector("#trk-oct").textContent = "Octava " + octava;
  }
  function pintarEstado() {
    const s = subs().lista[cur.s], celda = pista(cur.c)[cur.f];
    let txt;
    if (s.campo === "n") txt = `Nota: teclas Z S X D C… y Q 2 W 3 E… (octava ${octava}). 1 o < corta la nota. Supr borra. Se escribe con el instrumento ${hex(instActual)}.`;
    else if (s.campo === "i") txt = "Instrumento, en hexadecimal (00, 01… 0A, 0B…). Vacío: sigue el de la nota anterior.";
    else if (s.campo === "v") txt = "Volumen de la nota, de 0 a F. Vacío: volumen máximo.";
    else {
      const fx = celda && celda.fx && celda.fx[s.k];
      txt = fx ? `${fx[0]}${hex(fx[1])}: ${COMANDOS[fx[0]] || "comando desconocido"}` : `Efecto: escribe el comando (${CMDS.join(", ")}) y luego su valor en hexadecimal. «Comandos» los explica.`;
    }
    raiz.querySelector("#trk-estado").textContent = txt;
  }

  // ---------- Edición ----------
  const celdaEn = (c, f) => pista(c)[f];
  function escribir(fn, avanzar = true) {
    app.apuntar();
    const p = pista(cur.c), c = { ...(p[cur.f] || {}) };
    fn(c);
    if (c.fx) { c.fx = c.fx.map((x) => x || null); while (c.fx.length && !c.fx[c.fx.length - 1]) c.fx.pop(); if (!c.fx.length) delete c.fx; }
    p[cur.f] = Object.keys(c).length ? c : null;
    if (avanzar) cur.f = Math.min(C().filas - 1, cur.f + paso);
    app.cambio();
  }
  function borrarCampo(todo) {
    const s = subs().lista[cur.s];
    escribir((c) => {
      if (todo) { for (const k of Object.keys(c)) delete c[k]; return; }
      if (s.campo === "n") { delete c.n; delete c.i; delete c.v; }
      else if (s.campo === "i") delete c.i;
      else if (s.campo === "v") delete c.v;
      else if (c.fx) c.fx[s.k] = null;
    });
  }
  function teclaHex(d) {
    const s = subs().lista[cur.s];
    if (s.campo === "i") {
      escribir((c) => { const v = c.i ?? 0; c.i = s.nib ? (d << 4) | (v & 15) : (v & 0xF0) | d; c.i = Math.min(c.i, 255); }, !s.nib);
      if (s.nib) cur.s++; else cur.s--;
    } else if (s.campo === "v") escribir((c) => { c.v = d; });
    else if (s.campo === "fx" && s.parte !== "cmd") {
      escribir((c) => {
        c.fx = c.fx ? [...c.fx] : []; const fx = c.fx[s.k] ? [...c.fx[s.k]] : ["0", 0];
        fx[1] = s.parte === "hi" ? (d << 4) | (fx[1] & 15) : (fx[1] & 0xF0) | d; c.fx[s.k] = fx;
      }, s.parte === "lo");
      if (s.parte === "hi") cur.s++; else cur.s -= 2;
    }
  }
  function teclaComando(k) {
    const cmd = k.toUpperCase();
    if (!COMANDOS[cmd]) return false;
    const s = subs().lista[cur.s];
    escribir((c) => { c.fx = c.fx ? [...c.fx] : []; const fx = c.fx[s.k] ? [...c.fx[s.k]] : [cmd, 0]; fx[0] = cmd; c.fx[s.k] = fx; }, false);
    cur.s++;
    return true;
  }
  function teclaNota(n, clave) {
    const i = instActual;
    if (!pulsadas.has(clave)) { pulsadas.set(clave, cur.c); app.oir(cur.c, n, i); }
    if (!editar) return;
    escribir((c) => { c.n = n; c.i = i; });
  }
  function moverFilas(c, desde, delta) {
    // Inserta (delta = 1) o quita (delta = -1) una fila en la voz, desplazando las de debajo.
    const p = pista(c);
    if (delta > 0) { p.splice(desde, 0, null); p.length = C().filas; }
    else { p.splice(desde, 1); p.push(null); }
  }

  // Selección: si no hay, la celda del cursor.
  const zona = () => seleccion() || { f0: cur.f, f1: cur.f, c0: cur.c, c1: cur.c };
  function copiar(cortar) {
    const z = zona();
    portapapeles = [];
    for (let c = z.c0; c <= z.c1; c++) portapapeles.push(pista(c).slice(z.f0, z.f1 + 1).map((x) => (x ? copia(x) : null)));
    if (cortar) { app.apuntar(); for (let c = z.c0; c <= z.c1; c++) for (let f = z.f0; f <= z.f1; f++) pista(c)[f] = null; app.cambio(); }
    else app.aviso(`Copiadas ${z.f1 - z.f0 + 1} filas de ${z.c1 - z.c0 + 1} ${z.c1 > z.c0 ? "voces" : "voz"}.`, 1800);
  }
  function pegar() {
    if (!portapapeles) return app.aviso("No hay nada copiado.");
    app.apuntar();
    portapapeles.forEach((col, k) => {
      const c = cur.c + k; if (c >= nv()) return;
      col.forEach((x, j) => { const f = cur.f + j; if (f < C().filas) pista(c)[f] = x ? copia(x) : null; });
    });
    app.cambio();
  }
  function herramienta(h) {
    const z = zona();
    if (h === "copiar") return copiar(false);
    if (h === "cortar") return copiar(true);
    if (h === "pegar") return pegar();
    app.apuntar();
    for (let c = z.c0; c <= z.c1; c++) {
      const p = pista(c);
      if (/^-?\d+$/.test(h)) {
        for (let f = z.f0; f <= z.f1; f++) if (tieneNota(p[f])) p[f] = { ...p[f], n: Math.max(0, Math.min(95, p[f].n + +h)) };
      } else if (h === "invertir") {
        const tramo = p.slice(z.f0, z.f1 + 1).reverse(); tramo.forEach((x, j) => (p[z.f0 + j] = x));
      } else if (h === "interpolar") {
        const a = p[z.f0], b = p[z.f1], n = z.f1 - z.f0;
        if (!n) continue;
        const lin = (x, y, j) => Math.round(x + (y - x) * j / n);
        for (let j = 1; j < n; j++) {
          const f = z.f0 + j, c2 = { ...(p[f] || {}) };
          if (a?.v != null && b?.v != null) c2.v = lin(a.v, b.v, j);
          for (let k = 0; k < 2; k++) {
            const fa = a?.fx?.[k], fb = b?.fx?.[k];
            if (fa && fb && fa[0] === fb[0]) { c2.fx = c2.fx ? [...c2.fx] : []; while (c2.fx.length < k) c2.fx.push(null); c2.fx[k] = [fa[0], lin(fa[1], fb[1], j)]; }
          }
          p[f] = Object.keys(c2).length ? c2 : null;
        }
      } else if (h.startsWith("vol")) {
        const pct = +h.slice(3) / 100;
        for (let f = z.f0; f <= z.f1; f++) if (tieneNota(p[f])) p[f] = { ...p[f], v: Math.max(0, Math.min(15, Math.round((p[f].v ?? 15) * pct))) };
      }
    }
    app.cambio();
  }
  raiz.querySelectorAll("[data-h]").forEach((b) => (b.onclick = () => herramienta(b.dataset.h)));
  raiz.querySelector("#trk-escala").onchange = (e) => { if (e.target.value) herramienta("vol" + e.target.value); e.target.value = ""; };

  // ---------- Teclado ----------
  function teclaAbajo(e) {
    if (!activo()) return false;
    if (e.target.closest("input, select, textarea, dialog")) return false;
    const k = e.key, kl = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    const F = C().filas, sb = subs().lista, s = sb[cur.s];
    const mover = (df, dc, ds) => {
      if (e.shiftKey && !ctrl) { if (!selIni) selIni = { f: cur.f, c: cur.c }; }
      else if (!ctrl) selIni = selFin = null;
      cur.f = Math.max(0, Math.min(F - 1, cur.f + df));
      if (dc) { cur.c = (cur.c + dc + nv()) % nv(); }
      if (ds) {
        cur.s += ds;
        if (cur.s < 0) { cur.c = (cur.c - 1 + nv()) % nv(); cur.s = sb.length - 1; }
        if (cur.s >= sb.length) { cur.c = (cur.c + 1) % nv(); cur.s = 0; }
      }
      if (e.shiftKey && !ctrl) selFin = { f: cur.f, c: cur.c };
      verCursor(); pintar();
    };
    if (ctrl) {
      if (kl === "c") { copiar(false); return true; }
      if (kl === "x") { copiar(true); return true; }
      if (kl === "v") { pegar(); return true; }
      if (kl === "a") { const todo = seleccion() && seleccion().c0 === cur.c && seleccion().f0 === 0 && seleccion().f1 === F - 1 && seleccion().c1 === cur.c; selIni = { f: 0, c: todo ? 0 : cur.c }; selFin = { f: F - 1, c: todo ? nv() - 1 : cur.c }; pintar(); return true; }
      if (k === "ArrowUp" || k === "ArrowDown") { herramienta(String((k === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 12 : 1))); return true; }
      return false;   // deshacer y rehacer los atiende la página
    }
    switch (k) {
      case "ArrowUp": mover(-1); return true;
      case "ArrowDown": mover(1); return true;
      case "ArrowLeft": mover(0, 0, -1); return true;
      case "ArrowRight": mover(0, 0, 1); return true;
      case "Tab": cur.s = 0; mover(0, e.shiftKey ? -1 : 1); selIni = selFin = null; return true;
      case "PageUp": mover(-16); return true;
      case "PageDown": mover(16); return true;
      case "Home": mover(-F); return true;
      case "End": mover(F); return true;
      case "Escape": selIni = selFin = null; pintar(); return true;
      case "Delete": if (seleccion()) { app.apuntar(); const z = zona(); for (let c = z.c0; c <= z.c1; c++) for (let f = z.f0; f <= z.f1; f++) pista(c)[f] = null; app.cambio(); } else borrarCampo(e.shiftKey); return true;
      case "Insert": app.apuntar(); moverFilas(cur.c, cur.f, 1); app.cambio(); return true;
      case "Backspace": app.apuntar(); moverFilas(cur.c, cur.f, -1); app.cambio(); return true;
      case " ": app.tocar("cancion"); return true;
      case "Enter": if (e.shiftKey) app.tocar("cancion", { o: app.ordenSel, f: cur.f }); else app.tocar("bloque"); return true;
    }
    if (e.code === "NumpadAdd") { octava = Math.min(7, octava + 1); pintarAjustes(); pintarEstado(); return true; }
    if (e.code === "NumpadSubtract") { octava = Math.max(0, octava - 1); pintarAjustes(); pintarEstado(); return true; }
    if (e.repeat) return true;
    if (s.campo === "n") {
      if (CORTE.has(k)) { if (editar) escribir((c) => { c.n = -1; delete c.i; delete c.v; }); return true; }
      if (kl in TECLADO) { teclaNota(Math.min(95, octava * 12 + TECLADO[kl]), kl); return true; }
      return false;
    }
    if (!editar) return false;
    if (s.campo === "fx" && s.parte === "cmd") return teclaComando(kl);
    if (/^[0-9a-f]$/.test(kl)) { teclaHex(parseInt(kl, 16)); return true; }
    return false;
  }
  function teclaArriba(e) {
    const kl = e.key.toLowerCase();
    if (pulsadas.has(kl)) { const c = pulsadas.get(kl); pulsadas.delete(kl); if (![...pulsadas.values()].includes(c)) app.soltar(c); }
  }
  function verCursor() {
    const y = cur.f * RH;
    if (y < scroll.scrollTop + 28) scroll.scrollTop = Math.max(0, y - 28 - RH * 2);
    else if (y > scroll.scrollTop + scroll.clientHeight - RH * 3) scroll.scrollTop = y - scroll.clientHeight + RH * 4;
    const x = gutter() + cur.c * anchoVoz();
    if (x < scroll.scrollLeft) scroll.scrollLeft = x - gutter();
    else if (x + anchoVoz() > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = x + anchoVoz() - scroll.clientWidth;
  }

  // ---------- Ratón ----------
  function celdaDe(e) {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left - gutter(), y = e.clientY - r.top;
    const f = Math.max(0, Math.min(C().filas - 1, Math.floor(y / RH)));
    const c = Math.max(0, Math.min(nv() - 1, Math.floor(x / anchoVoz())));
    const dentro = (x - c * anchoVoz()) / cw - 1;
    const sb = subs().lista;
    let s = 0; sb.forEach((q, k) => { if (dentro >= q.x - 0.5) s = k; });
    return { f, c, s };
  }
  let arrastrando = false;
  cv.addEventListener("pointerdown", (e) => {
    cv.focus();
    const p = celdaDe(e);
    if (e.shiftKey) { if (!selIni) selIni = { f: cur.f, c: cur.c }; selFin = { f: p.f, c: p.c }; }
    else { selIni = { f: p.f, c: p.c }; selFin = null; }
    cur = p; arrastrando = true; cv.setPointerCapture(e.pointerId); pintar();
  });
  cv.addEventListener("pointermove", (e) => {
    if (!arrastrando) return;
    const p = celdaDe(e);
    if (p.f !== (selFin?.f ?? selIni.f) || p.c !== (selFin?.c ?? selIni.c)) { selFin = { f: p.f, c: p.c }; cur = { ...cur, f: p.f, c: p.c }; pintarRejilla(); }
  });
  cv.addEventListener("pointerup", () => { arrastrando = false; if (selIni && !selFin) selIni = null; pintar(); });
  cv.addEventListener("dblclick", () => app.tocar("cancion", { o: app.ordenSel, f: cur.f }));

  // ---------- Controles ----------
  raiz.querySelector("#trk-oct-menos").onclick = () => { octava = Math.max(0, octava - 1); pintarAjustes(); pintarEstado(); };
  raiz.querySelector("#trk-oct-mas").onclick = () => { octava = Math.min(7, octava + 1); pintarAjustes(); pintarEstado(); };
  raiz.querySelector("#trk-paso").onchange = (e) => { paso = +e.target.value; cv.focus(); };
  raiz.querySelector("#trk-editar").onchange = (e) => { editar = e.target.checked; cv.focus(); };
  raiz.querySelector("#trk-groove").onchange = (e) => {
    const v = e.target.value.trim();
    const g = v ? v.split(/[\s,]+/).map(Number).filter((x) => x >= 1 && x <= 31) : [];
    app.apuntar();
    if (g.length) C().groove = g; else delete C().groove;
    app.cambio();
    if (v && !g.length) app.aviso("El groove son números del 1 al 31 separados por espacios, por ejemplo «7 5».");
  };
  raiz.querySelector("#trk-hz").onchange = (e) => { app.apuntar(); C().variante = (C().variante & 1) | +e.target.value; app.cambio(); };
  raiz.querySelector("#trk-ayuda-fx").onclick = () => app.dialogo(el("h3", {}, "Comandos de efecto"),
    el("p", { class: "suave", style: "margin-top:0" }, "Cada efecto es una letra o cifra y un valor de 00 a FF (x e y son sus dos cifras). Los de nota (0, 1, 2, 4 y 9) duran hasta la nota siguiente; con 00 se quitan antes."),
    el("dl", { class: "trk-cmds" }, Object.entries(COMANDOS).flatMap(([k, v]) => [el("dt", {}, k + "xx"), el("dd", {}, v)])),
    el("p", { class: "suave" }, "Los efectos del modo guiado son estos mismos: vibrato es 4, deslizar es 3 y arpegio es 0."),
    app.pie(el("button", { class: "btn", onclick: app.cerrar }, "Cerrar")));
  raiz.querySelector("#trk-tablas").onclick = () => editarTablas(instActual);
  raiz.querySelector("#trk-sencillo").onclick = () => app.editarInstrumento(instActual);
  raiz.querySelector("#trk-nuevo").onclick = () => {
    app.apuntar();
    const x = copia(C().instrumentos[instActual]); x.nombre = "Instrumento " + hex(C().instrumentos.length);
    C().instrumentos.push(x); instActual = C().instrumentos.length - 1; app.cambio(); editarTablas(instActual);
  };
  raiz.querySelector("#trk-borrar-inst").onclick = () => {
    const i = instActual, c = C();
    const usado = c.patrones.some((pv) => pv.some((p) => p.some((x) => x && x.i === i)));
    if (usado) return app.aviso("Este instrumento suena en la canción: quítalo de las notas antes de borrarlo.");
    if (c.instrumentos.length < 2) return;
    if (!confirm(`¿Borrar el instrumento ${hex(i)} «${c.instrumentos[i].nombre}»?`)) return;
    app.apuntar();
    c.instrumentos.splice(i, 1);
    c.patrones.forEach((pv) => pv.forEach((p) => p.forEach((x) => { if (x && x.i > i) x.i--; })));
    c.porVoz = (c.porVoz || []).map((x) => (x > i ? x - 1 : x === i ? 0 : x));
    instActual = Math.max(0, i - 1); app.cambio();
  };

  // ---------- Editor de tablas ----------
  function editarTablas(i) {
    const x = C().instrumentos[i]; if (!x) return;
    const maq = C().maquina, canal = x.canal || "pulso";
    let tPrueba = null;
    const tocado = () => { app.enviarCancion(); app.guardar(); clearTimeout(tPrueba); tPrueba = setTimeout(() => app.oirUn(cur.c, x.tipo === "bateria" ? x.nota : octava * 12, i, 15, 700), 150); };
    const cuerpo = el("div", { class: "tablas" });
    // Una tabla se escribe como valores separados por espacios; «|» marca desde dónde se repite.
    const tabla = (nombre, clave, ayuda, { enHex = false, min = 0, max = 255, abs = false } = {}) => {
      const m = x[clave];
      const fmt = (v) => (enHex ? hex(v) : String(v));
      const txt = !m || !m.v ? "" : m.b != null && m.b >= 0 ? [...m.v.slice(0, m.b).map(fmt), "|", ...m.v.slice(m.b).map(fmt)].join(" ") : m.v.map(fmt).join(" ");
      const inp = el("input", { type: "text", value: txt, spellcheck: "false", placeholder: "vacío" });
      const lienzo = el("canvas", { class: "mini" });
      const dibujar = () => {
        const mm = x[clave], w = lienzo.clientWidth || 300, h = 34, g = app.lienzo(lienzo, w, h);
        g.clearRect(0, 0, w, h); if (!mm || !mm.v) return;
        const lo = Math.min(...mm.v, 0), hi = Math.max(...mm.v, 1), bw = Math.min(14, w / mm.v.length);
        mm.v.forEach((v, k) => { g.fillStyle = mm.b != null && mm.b >= 0 && k >= mm.b ? "#ffd166" : app.color(i); const y = h - (v - lo) / (hi - lo || 1) * (h - 4) - 2; g.fillRect(k * bw + 1, Math.min(y, h - 2), bw - 2, Math.max(2, h - y)); });
      };
      inp.oninput = () => {
        const t = inp.value.trim();
        if (!t) { delete x[clave]; inp.classList.remove("mal"); tocado(); dibujar(); return; }
        const partes = t.split("|");
        if (partes.length > 2) return inp.classList.add("mal");
        const leer = (s) => s.trim() ? s.trim().split(/[\s,]+/).map((v) => (enHex ? parseInt(v, 16) : parseInt(v, 10))) : [];
        const a = leer(partes[0]), b = partes.length > 1 ? leer(partes[1]) : [];
        const v = [...a, ...b];
        if (!v.length || v.some((n) => isNaN(n) || n < min || n > max)) return inp.classList.add("mal");
        inp.classList.remove("mal");
        x[clave] = { v, ...(partes.length > 1 && b.length ? { b: a.length } : {}), ...(abs || x[clave]?.abs ? { abs: x[clave]?.abs ?? abs } : {}) };
        tocado(); dibujar();
      };
      requestAnimationFrame(dibujar);
      const fila = el("div", { class: "tabla" }, el("b", {}, nombre), inp, lienzo, el("small", { class: "suave" }, ayuda));
      if (clave === "tono") fila.append(el("label", { class: "chk" }, el("input", { type: "checkbox", checked: !!x.tono?.abs, onchange: (e) => { if (x.tono) { x.tono.abs = e.target.checked; if (!e.target.checked) delete x.tono.abs; tocado(); } } }), "Notas fijas (0 = Do0, 57 = La4): la nota escrita no cuenta, como en la percusión"));
      return fila;
    };
    const campo = (nombre, valor, alCambiar, ayuda, attrs = {}) => el("label", { class: "ctl2" }, nombre,
      el("input", { type: attrs.type || "text", value: valor ?? "", spellcheck: "false", style: "width:90px", ...attrs, oninput: (e) => { if (alCambiar(e.target.value) === false) e.target.classList.add("mal"); else { e.target.classList.remove("mal"); tocado(); } } }),
      ayuda ? el("small", { class: "suave" }, ayuda) : null);
    const numero = (v, lo, hi, base = 10) => { const n = parseInt(v, base); return isNaN(n) || n < lo || n > hi ? null : n; };

    cuerpo.append(
      campo("Nombre", x.nombre, (v) => { x.nombre = v; }),
      el("label", { class: "ctl2" }, "Tipo", el("select", { onchange: (e) => { if (e.target.value === "bateria") { x.tipo = "bateria"; x.nota = x.nota ?? 36; } else { delete x.tipo; } tocado(); } },
        el("option", { value: "", selected: x.tipo !== "bateria" }, "Melodía"), el("option", { value: "bateria", selected: x.tipo === "bateria" }, "Batería (una fila en el modo guiado)"))),
      x.tipo === "bateria" ? campo("Nota en batería", x.nota, (v) => { const n = numero(v, 0, 95); if (n == null) return false; x.nota = n; }, "la que se escribe al poner un golpe") : "");
    if (maq === "sid") {
      cuerpo.append(
        tabla("Onda", "onda", "Byte de control por fotograma, en hexadecimal: 10 triángulo, 20 sierra, 40 pulso, 80 ruido; +04 anillo, +02 sincronía (la puerta la pone el secuenciador).", { enHex: true }),
        tabla("Tono", "tono", "Semitonos que se suman a la nota en cada fotograma. «0 | 0 4 7» es un arpegio mayor que se repite.", { min: -96, max: 96 }),
        campo("ADSR", hex(x.adsr?.[0] ?? 9) + hex(x.adsr?.[1] ?? 0), (v) => { if (!/^[0-9a-f]{4}$/i.test(v)) return false; x.adsr = [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2), 16)]; }, "4 cifras hex: ataque, caída, sostenido, relajación"),
        campo("Reinicio duro", null, () => {}, "", { type: "checkbox", checked: x.dureza !== false, onchange: (e) => { x.dureza = e.target.checked; tocado(); } }),
        el("h4", {}, "Pulso"),
        campo("Inicio", hex(x.pulso?.ini ?? 0x800, 3), (v) => { const n = numero(v, 0, 4095, 16); if (n == null) return false; x.pulso = { vel: 0, ...(x.pulso || {}), ini: n }; }, "000-FFF"),
        campo("Velocidad", x.pulso?.vel ?? 0, (v) => { const n = numero(v, -256, 256); if (n == null) return false; x.pulso = { ini: 0x800, ...(x.pulso || {}), vel: n }; }, "por fotograma; rebota entre mínimo y máximo"),
        campo("Mínimo", hex(x.pulso?.min ?? 0x200, 3), (v) => { const n = numero(v, 0, 4095, 16); if (n == null) return false; x.pulso = { ini: 0x800, vel: 0, ...(x.pulso || {}), min: n }; }),
        campo("Máximo", hex(x.pulso?.max ?? 0xE00, 3), (v) => { const n = numero(v, 0, 4095, 16); if (n == null) return false; x.pulso = { ini: 0x800, vel: 0, ...(x.pulso || {}), max: n }; }),
        el("h4", {}, "Filtro"),
        el("label", { class: "ctl2" }, "Modo", el("select", { onchange: (e) => { const m = e.target.value; if (!m) delete x.filtro; else x.filtro = { corte: 800, vel: 0, reso: 8, min: 0, max: 2047, ...(x.filtro || {}), modo: m }; tocado(); } },
          [["Sin filtro", ""], ["Paso bajo (graves)", "lp"], ["Paso banda (medios)", "bp"], ["Paso alto (agudos)", "hp"]].map(([t, v]) => el("option", { value: v, selected: (x.filtro?.modo || "") === v }, t)))),
        campo("Corte", x.filtro?.corte ?? 800, (v) => { const n = numero(v, 0, 2047); if (n == null || !x.filtro) return false; x.filtro.corte = n; }, "0-2047"),
        campo("Velocidad", x.filtro?.vel ?? 0, (v) => { const n = numero(v, -2047, 2047); if (n == null || !x.filtro) return false; x.filtro.vel = n; }, "por fotograma, entre mínimo y máximo"),
        campo("Resonancia", x.filtro?.reso ?? 8, (v) => { const n = numero(v, 0, 15); if (n == null || !x.filtro) return false; x.filtro.reso = n; }, "0-15"),
        campo("Mínimo", x.filtro?.min ?? 0, (v) => { const n = numero(v, 0, 2047); if (n == null || !x.filtro) return false; x.filtro.min = n; }),
        campo("Máximo", x.filtro?.max ?? 2047, (v) => { const n = numero(v, 0, 2047); if (n == null || !x.filtro) return false; x.filtro.max = n; }));
    } else if (maq === "ay") {
      cuerpo.append(
        tabla("Sonido", "onda", "Por fotograma: 1 tono, 2 ruido, 3 tono y ruido, 4 zumbador, 5 zumbador con tono.", { min: 1, max: 5 }),
        tabla("Volumen", "vol", "0-15 por fotograma.", { min: 0, max: 15 }),
        tabla("Tono", "tono", "Semitonos que se suman a la nota en cada fotograma.", { min: -96, max: 96 }),
        tabla("Ruido", "ruido", "Periodo del ruido por fotograma: 0 agudo, 31 grave (es el mismo para las tres voces).", { min: 0, max: 31 }),
        campo("Relajación", x.suelta ?? 0, (v) => { const n = numero(v, 0, 255); if (n == null) return false; x.suelta = n; }, "fotogramas que tarda en apagarse al cortar la nota"),
        el("label", { class: "ctl2" }, "Forma del zumbador", el("select", { onchange: (e) => { x.forma = +e.target.value; tocado(); } },
          [["8 · sierra que baja", 8], ["10 · triángulo", 10], ["12 · sierra que sube", 12], ["14 · triángulo invertido", 14]].map(([t, v]) => el("option", { value: v, selected: (x.forma ?? 8) === v }, t)))));
    } else {
      if (canal === "pulso") cuerpo.append(tabla("Ciclo de trabajo", "onda", "Por fotograma: 0 = 12,5 %, 1 = 25 %, 2 = 50 %, 3 = 75 %.", { min: 0, max: 3 }));
      if (canal === "onda") {
        cuerpo.append(tabla("Volumen", "vol", "Por fotograma, 0-15 (la voz de onda solo tiene 100 %, 50 %, 25 % y silencio).", { min: 0, max: 15 }),
          campo("Onda", (x.ondaGB || TRIANGULO).map((v) => v.toString(16).toUpperCase()).join(""), (v) => { if (!/^[0-9a-f]{32}$/i.test(v)) return false; x.ondaGB = [...v].map((d) => parseInt(d, 16)); }, "32 cifras hex, una por paso (0-F)", { style: "width:280px;font-family:var(--mono)" }),
          el("div", { class: "trk-botones" }, [["Triángulo", TRIANGULO], ["Sierra", SIERRA_GB], ["Seno", SENO_GB], ["Cuadrada", CUADRADA_GB]].map(([t, o]) => el("button", { class: "btn peq", onclick: () => { x.ondaGB = [...o]; tocado(); editarTablas(i); } }, t))));
      }
      if (canal === "ruido") cuerpo.append(tabla("Ruido (NR43)", "ruido", "Registro del ruido por fotograma, en hex: la cifra alta es el tono (0 agudo, 7 grave) y 08 lo hace metálico.", { enHex: true }));
      if (canal !== "onda") cuerpo.append(campo("Envolvente", (x.env || [12, 0, 0]).map((v) => v.toString(16).toUpperCase()).join(""), (v) => { if (!/^[0-9a-f][01][0-7]$/i.test(v)) return false; x.env = [parseInt(v[0], 16), +v[1], +v[2]]; }, "3 cifras: volumen (0-F), sube (1) o baja (0), ritmo (0 = fijo, 1 rápido … 7 lento)"));
      if (canal !== "ruido") cuerpo.append(tabla("Tono", "tono", "Semitonos que se suman a la nota en cada fotograma.", { min: -96, max: 96 }));
    }
    if (!(maq === "gb" && canal === "ruido")) cuerpo.append(el("h4", {}, "Vibrato del instrumento"),
      campo("Velocidad", Math.round((x.vib?.vel ?? 0) * 10), (v) => { const n = numero(v, 0, 15); if (n == null) return false; if (!n) delete x.vib; else x.vib = { prof: 0.2, ret: 10, ...(x.vib || {}), vel: n / 10 }; }, "0-15 (0 = sin vibrato)"),
      campo("Profundidad", Math.round((x.vib?.prof ?? 0) * 10), (v) => { const n = numero(v, 0, 15); if (n == null) return false; if (x.vib) x.vib.prof = n / 10; }, "décimas de semitono"),
      campo("Retardo", x.vib?.ret ?? 10, (v) => { const n = numero(v, 0, 255); if (n == null) return false; if (x.vib) x.vib.ret = n; }, "fotogramas antes de empezar"));
    const fab = FABRICA[maq].find((y) => y.nombre === x.nombre && (y.canal || "") === (x.canal || ""));
    app.apuntar();
    app.dialogo(el("h3", {}, `Tablas del instrumento ${hex(i)}`),
      el("p", { class: "suave", style: "margin-top:0" }, "Cada tabla dice qué hace el instrumento fotograma a fotograma (50 por segundo; 60 en la Game Boy). Escribe los valores separados por espacios; lo que va después de «|» se repite mientras suena la nota. Sin «|», se queda en el último valor."),
      cuerpo,
      app.pie(fab ? el("button", { class: "btn", onclick: () => { Object.keys(x).forEach((k) => delete x[k]); Object.assign(x, copia(fab)); tocado(); editarTablas(i); } }, "Volver al original") : null,
        el("button", { class: "btn", onclick: () => app.oirUn(cur.c, x.tipo === "bateria" ? x.nota : octava * 12, i, 15, 900) }, "▶ Oír"),
        el("button", { class: "btn primario", onclick: () => { app.cerrar(); app.cambio(); } }, "Hecho")));
  }

  // ---------- Notas que llegan de fuera (teclado MIDI) ----------
  function notaExterna(n, vel, on) {
    if (!on) { app.soltar(cur.c); return; }
    app.oir(cur.c, n, instActual, conVol() ? Math.max(1, Math.round(vel / 127 * 15)) : 15);
    if (!editar) return;
    escribir((c) => { c.n = n; c.i = instActual; if (conVol()) { const v = Math.max(1, Math.round(vel / 127 * 15)); if (v < 15) c.v = v; else delete c.v; } });
  }

  function activo() { return document.body.classList.contains("tracker"); }
  function mostrar() {
    instActual = app.instVoz(cur.c);
    pintar();
    requestAnimationFrame(() => { cv.focus({ preventScroll: true }); verCursor(); });
  }

  return { pintar, pintarCabezal, teclaAbajo, teclaArriba, mostrar, notaExterna, activo, editarTablas };
}
