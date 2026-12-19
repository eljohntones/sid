// Motor de sonido del Amstrad CPC para el reproductor.
// - Músicas de CPCMix: ejecuta el programa original en un Z80 emulado y captura lo
//   que escribe en el chip AY por los puertos del CPC (&F4xx datos, &F6xx control).
// - Secuencias de registros (YM convertidos): 16 bytes por fotograma, 13 = 0xFF si
//   ese fotograma no reinicia la envolvente.
// El sonido lo genera ayumi (emulación del AY-3-8912 a 1 MHz), 50 fotogramas por segundo.
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include "z80.h"
#include "ayumi.h"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define API EMSCRIPTEN_KEEPALIVE
#else
#define API
#endif

static uint8_t mem[65536], orig[65536];
static int origBase, origLen;
static uint8_t psg[16], ppiA, sel, ctrl, r13escrito, vs;
static z80 cpu;
static struct ayumi ay;
static int rate = 44100, modo = 0;          // 1 = CPCMix, 2 = secuencia
static uint16_t dInit, dPlay, dFin;
static int t0, t1, terminado, mascara;
static uint8_t *frames; static int nFrames, fActual;
static double porTick, acumulado;

static uint8_t rd(void *u, uint16_t a) { (void)u; return mem[a]; }
static void wr(void *u, uint16_t a, uint8_t v) { (void)u; mem[a] = v; }
static void out(z80 *z, uint8_t port, uint8_t v) {
  (void)port; uint8_t hi = z->b;
  if (hi == 0xF4) ppiA = v;
  else if (hi == 0xF6) {
    ctrl = v & 0xC0;
    if (ctrl == 0xC0) sel = ppiA & 15;
    else if (ctrl == 0x80) { psg[sel] = ppiA; if (sel == 13) r13escrito = 1; }
  }
}
static uint8_t in(z80 *z, uint8_t port) {
  (void)port; uint8_t hi = z->b;
  if (hi == 0xF4 && ctrl == 0x40) return psg[sel];
  if (hi == 0xF5) { vs ^= 1; return 0x1E | vs; }
  return 0xFF;
}
#define STUB 0xFF00
static int llamar(uint16_t dir, uint8_t a) {
  mem[STUB] = 0xCD; mem[STUB + 1] = dir & 255; mem[STUB + 2] = dir >> 8; mem[STUB + 3] = 0x76;
  cpu.pc = STUB; cpu.sp = 0xFEF0; cpu.a = a; cpu.halted = 0; cpu.iff1 = cpu.iff2 = 0;
  unsigned long c0 = cpu.cyc;
  while (!cpu.halted) { z80_step(&cpu); if (cpu.cyc - c0 > 4000000UL) return -1; }
  return 0;
}
static void aplicar(const uint8_t *r, int r13) {
  for (int c = 0; c < 3; c++) {
    int mudo = (mascara >> c) & 1;
    ayumi_set_tone(&ay, c, r[c * 2] | ((r[c * 2 + 1] & 15) << 8));
    ayumi_set_mixer(&ay, c, mudo ? 1 : (r[7] >> c) & 1, mudo ? 1 : (r[7] >> (c + 3)) & 1, mudo ? 0 : (r[8 + c] >> 4) & 1);
    ayumi_set_volume(&ay, c, mudo ? 0 : r[8 + c] & 15);
  }
  ayumi_set_noise(&ay, r[6] & 31);
  ayumi_set_envelope(&ay, r[11] | (r[12] << 8));
  if (r13 >= 0) ayumi_set_envelope_shape(&ay, r13 & 15);
}
// Un fotograma (1/50 s): devuelve 0 si la música ha terminado.
static int tick(void) {
  if (terminado) return 0;
  if (modo == 1) {
    r13escrito = 0;
    if (llamar(dPlay, 0)) { terminado = 1; return 0; }
    aplicar(psg, r13escrito ? psg[13] : -1);
    if (dFin && mem[dFin] == 0) terminado = 1;
  } else if (modo == 2) {
    if (fActual >= nFrames) { terminado = 1; return 0; }
    const uint8_t *r = frames + fActual * 16; fActual++;
    memcpy(psg, r, 14);
    aplicar(r, r[13] == 0xFF ? -1 : r[13]);
  }
  return 1;
}
static void reiniciarAy(void) {
  ayumi_configure(&ay, 0, 1000000, rate);
  ayumi_set_pan(&ay, 0, 0.25, 0); ayumi_set_pan(&ay, 1, 0.5, 0); ayumi_set_pan(&ay, 2, 0.75, 0);
  memset(psg, 0, sizeof psg); psg[7] = 0x3F; aplicar(psg, -1);
  porTick = rate / 50.0; acumulado = 0; terminado = 0;
}
API void cpc_configurar(int r) { rate = r > 0 ? r : 44100; }
// Carga un binario de CPCMix. Devuelve el número de temas o un número negativo.
API int cpc_cargar_bin(const uint8_t *p, int n) {
  if (n < 35 || memcmp(p + 25, "Megachur", 8)) return -1;
  int base = p[0] | p[1] << 8;
  if (base + n > STUB - 0x200) return -2;
  dInit = p[4] | p[5] << 8; dPlay = p[12] | p[13] << 8; dFin = p[14] | p[15] << 8;
  t0 = p[8]; t1 = p[9] < p[8] ? p[8] : p[9];
  memcpy(orig + base, p, n); origBase = base; origLen = n; modo = 1;
  return t1 - t0 + 1;
}
// Carga una secuencia de registros (16 bytes por fotograma).
API int cpc_cargar_frames(const uint8_t *p, int n) {
  free(frames); nFrames = n / 16; frames = malloc(nFrames * 16 + 1); memcpy(frames, p, nFrames * 16);
  modo = 2; return 1;
}
// Empieza el tema «tema» (0 = el primero) saltándose «saltar» fotogramas.
API int cpc_empezar(int tema, int saltar) {
  reiniciarAy();
  if (modo == 1) {
    memset(mem, 0, sizeof mem); memcpy(mem + origBase, orig + origBase, origLen);
    z80_init(&cpu); cpu.read_byte = rd; cpu.write_byte = wr; cpu.port_in = in; cpu.port_out = out;
    memset(psg, 0, sizeof psg);
    if (llamar(dInit, (uint8_t)(t0 + tema))) return -1;
  } else fActual = 0;
  for (int i = 0; i < saltar && tick(); i++) {}
  return 0;
}
API void cpc_silenciar(int m) { mascara = m; }
API const uint8_t *cpc_registros(void) { return psg; }
// Genera n muestras estéreo (int16 intercaladas). Devuelve cuántas ha generado.
API int cpc_generar(int16_t *outp, int n) {
  int i = 0;
  for (; i < n; i++) {
    if (acumulado <= 0) { if (!tick()) break; acumulado += porTick; }
    acumulado -= 1;
    ayumi_process(&ay); ayumi_remove_dc(&ay);
    double l = ay.left * 0.7, r = ay.right * 0.7;
    if (l > 1) l = 1; if (l < -1) l = -1; if (r > 1) r = 1; if (r < -1) r = -1;
    outp[i * 2] = (int16_t)(l * 32767); outp[i * 2 + 1] = (int16_t)(r * 32767);
  }
  return i;
}
API int cpc_fotograma(void) { return tick(); }
