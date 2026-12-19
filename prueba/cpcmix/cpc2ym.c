// Convierte una música de CPCMix (binario con cabecera "Megachur") en un archivo YM5.
// Emula solo el Z80 y captura lo que el programa escribe en el chip AY a través
// de los puertos del Amstrad (PPI: &F4xx datos, &F6xx control).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "z80.h"

static uint8_t mem[65536];
static uint8_t psg[16], ppiA, sel, ctrl, r13escrito, vs;
static uint8_t rd(void *u, uint16_t a) { (void)u; return mem[a]; }
static void wr(void *u, uint16_t a, uint8_t v) { (void)u; mem[a] = v; }
static void out(z80 *z, uint8_t port, uint8_t v) {
  (void)port;
  uint8_t hi = z->b;
  if (hi == 0xF4) ppiA = v;
  else if (hi == 0xF6) {
    ctrl = v & 0xC0;
    if (ctrl == 0xC0) sel = ppiA & 15;
    else if (ctrl == 0x80) { psg[sel] = ppiA; if (sel == 13) r13escrito = 1; }
  }
}
static uint8_t in(z80 *z, uint8_t port) {
  (void)port;
  uint8_t hi = z->b;
  if (hi == 0xF4 && ctrl == 0x40) return psg[sel];
  if (hi == 0xF5) { vs ^= 1; return 0x1E | vs; }
  return 0xFF;
}
#define STUB 0xFF00
static int llamar(z80 *z, uint16_t dir, uint8_t a) {
  // CALL dir ; HALT, en STUB; pila justo debajo
  mem[STUB] = 0xCD; mem[STUB + 1] = dir & 255; mem[STUB + 2] = dir >> 8; mem[STUB + 3] = 0x76;
  z->pc = STUB; z->sp = 0xFEF0; z->a = a; z->halted = 0; z->iff1 = z->iff2 = 0;
  unsigned long c = 0;
  while (!z->halted) {
    unsigned long antes = z->cyc; z80_step(z); c += z->cyc - antes;
    if (c > 4000000) return -1;            // no vuelve: más de 1 s de procesador en una llamada
    if (z->pc == STUB + 3 && 0) break;
  }
  return z->pc == STUB + 4 || z->pc == STUB + 3 ? 0 : -2;
}
static uint16_t w(uint8_t *b, int i) { return b[i] | (b[i + 1] << 8); }
static void be32(FILE *f, uint32_t v) { fputc(v >> 24, f); fputc(v >> 16, f); fputc(v >> 8, f); fputc(v, f); }
static void be16(FILE *f, uint16_t v) { fputc(v >> 8, f); fputc(v, f); }

int main(int argc, char **argv) {
  if (argc < 3) { fprintf(stderr, "uso: cpc2ym archivo.BIN info | cpc2ym archivo.BIN tema salida.ym segs titulo autor\n"); return 2; }
  FILE *f = fopen(argv[1], "rb"); if (!f) return 3;
  static uint8_t buf[65536]; size_t n = fread(buf, 1, sizeof buf, f); fclose(f);
  if (n < 35 || memcmp(buf + 25, "Megachur", 8)) { printf("{\"error\":\"cabecera\"}\n"); return 4; }
  uint16_t base = w(buf, 0), init = w(buf, 4), play = w(buf, 12), fin = w(buf, 14);
  uint8_t t0 = buf[8], t1 = buf[9], sistema = buf[24];
  if (!strcmp(argv[2], "info")) {
    printf("{\"base\":%u,\"init\":%u,\"play\":%u,\"fin\":%u,\"t0\":%u,\"t1\":%u,\"sistema\":%u,\"tam\":%zu}\n", base, init, play, fin, t0, t1, sistema, n);
    return 0;
  }
  int tema = atoi(argv[2]); double segs = atof(argv[4]);
  if (base + n > STUB - 0x200) { printf("{\"error\":\"memoria\"}\n"); return 5; }
  memcpy(mem + base, buf, n);
  z80 z; z80_init(&z); z.read_byte = rd; z.write_byte = wr; z.port_in = in; z.port_out = out;
  if (llamar(&z, init, (uint8_t)tema)) { printf("{\"error\":\"init\"}\n"); return 6; }
  int max = (int)(segs * 50), nf = 0, motivo = 0, mudos = 0, sonando = 0;
  uint8_t *dat = malloc((size_t)max * 16);
  for (; nf < max; nf++) {
    r13escrito = 0;
    if (llamar(&z, play, 0)) { motivo = 2; break; }
    for (int r = 0; r < 16; r++) dat[nf * 16 + r] = psg[r];
    dat[nf * 16 + 13] = r13escrito ? psg[13] : 0xFF;
    dat[nf * 16 + 14] = dat[nf * 16 + 15] = 0;
    // ¿suena algo? (algún canal con volumen y tono o ruido activo)
    int m = psg[7], vol = 0;
    for (int c = 0; c < 3; c++) { int v = psg[8 + c] & 31; int on = !((m >> c) & 1) || !((m >> (c + 3)) & 1); if (v && on) vol = 1; }
    if (vol) { sonando++; mudos = 0; } else if (++mudos > 50 * 4 && sonando) { nf -= mudos - 1; motivo = 3; nf++; break; }
    if (fin && mem[fin] == 0) { nf++; motivo = 1; break; }
  }
  FILE *o = fopen(argv[3], "wb");
  fwrite("YM5!LeOnArD!", 1, 12, o); be32(o, nf); be32(o, 1); be16(o, 0); be32(o, 1000000); be16(o, 50); be32(o, 0); be16(o, 0);
  fputs(argc > 5 ? argv[5] : "", o); fputc(0, o); fputs(argc > 6 ? argv[6] : "", o); fputc(0, o); fputs("Convertido desde CPCMix (Megachur)", o); fputc(0, o);
  for (int r = 0; r < 16; r++) for (int i = 0; i < nf; i++) fputc(dat[i * 16 + r], o);
  fwrite("End!", 1, 4, o); fclose(o);
  printf("{\"frames\":%d,\"motivo\":%d,\"sonando\":%d}\n", nf, motivo, sonando);
  return 0;
}
