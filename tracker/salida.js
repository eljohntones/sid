// Salida de audio de «Componer» (AudioWorklet). Pide al worker trozos pequeños de audio y los
// reproduce; cuando empieza un trozo avisa a la página de qué fila está sonando.
class Salida extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cola = []; this.pos = 0; this.enCola = 0; this.pedidas = 0;
    this.objetivo = 2048; this.trozo = 512; this.cortes = 0;
    this.port.onmessage = (e) => {
      if (e.data.t === "puerto") {
        this.w = e.data.puerto;
        this.w.onmessage = (m) => { const d = m.data; this.activo = true; this.cola.push(d); this.enCola += d.l.length; this.pedidas -= d.l.length; };
        this.pedir();
      }
    };
  }
  pedir() {
    while (this.enCola + this.pedidas < this.objetivo) { this.w.postMessage({ t: "pide", n: this.trozo }); this.pedidas += this.trozo; }
  }
  process(_, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0];
    let i = 0;
    while (i < L.length && this.cola.length) {
      const c = this.cola[0];
      if (this.pos === 0) this.port.postMessage({ info: c.info, voces: c.voces });
      const n = Math.min(L.length - i, c.l.length - this.pos);
      L.set(c.l.subarray(this.pos, this.pos + n), i); R.set(c.r.subarray(this.pos, this.pos + n), i);
      i += n; this.pos += n; this.enCola -= n;
      if (this.pos >= c.l.length) { this.cola.shift(); this.pos = 0; }
    }
    if (i < L.length) {
      L.fill(0, i); R.fill(0, i);
      // Si el audio no llega a tiempo, se guarda más margen (hasta unos 180 ms).
      if (this.activo && ++this.cortes > 2 && this.objetivo < 8192) { this.objetivo += 512; this.cortes = 0; }
    }
    if (this.w) this.pedir();
    return true;
  }
}
registerProcessor("tracker-salida", Salida);
