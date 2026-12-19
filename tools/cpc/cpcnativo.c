// Herramienta para crear el índice: duración de cada tema y prueba de sonido.
// uso: cpcnativo archivo.BIN            -> JSON con temas y duraciones
//      cpcnativo archivo.BIN tema segs salida.raw   -> sonido (para escuchar pruebas)
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
int cpc_cargar_bin(const uint8_t *, int); int cpc_empezar(int, int); int cpc_fotograma(void);
const uint8_t *cpc_registros(void); void cpc_configurar(int); int cpc_generar(int16_t *, int);
#define MAX 30000   /* 10 minutos */
static uint32_t huella[MAX];
static int suena(const uint8_t *r) {
  for (int c = 0; c < 3; c++) { int v = r[8 + c] & 31, on = !((r[7] >> c) & 1) || !((r[7] >> (c + 3)) & 1); if (v && on) return 1; }
  return 0;
}
int main(int argc, char **argv) {
  static uint8_t b[65536]; FILE *f = fopen(argv[1], "rb"); if (!f) return 2; int n = fread(b, 1, sizeof b, f); fclose(f);
  int temas = cpc_cargar_bin(b, n);
  if (temas < 0) { printf("{\"error\":%d}\n", temas); return 0; }
  if (argc > 4) {
    cpc_configurar(44100); cpc_empezar(atoi(argv[2]), 0);
    int total = (int)(atof(argv[3]) * 44100); int16_t *o = malloc(total * 4); int g = cpc_generar(o, total);
    FILE *w = fopen(argv[4], "wb"); fwrite(o, 4, g, w); fclose(w); return 0;
  }
  printf("{\"temas\":[");
  for (int t = 0; t < temas && t < 40; t++) {
    int frames = 0, sonando = 0, mudos = 0, motivo = 0, bucle = -1;
    if (cpc_empezar(t, 0)) { printf("%s[0,0]", t ? "," : ""); continue; }
    for (; frames < MAX; frames++) {
      if (!cpc_fotograma()) { motivo = 1; break; }
      const uint8_t *r = cpc_registros();
      uint32_t h = 2166136261u; for (int i = 0; i < 14; i++) h = (h ^ r[i]) * 16777619u;
      huella[frames] = h;
      if (suena(r)) { sonando++; mudos = 0; } else if (++mudos > 200 && sonando) { frames -= mudos - 1; motivo = 3; break; }
      // ¿Se repite? Los últimos 400 fotogramas ya sonaron igual antes: la música ha vuelto a empezar.
      if (frames >= 1200 && frames % 50 == 0) {
        const int V = 400; int fin = frames - V + 1;
        for (int k = 0; k + V <= fin - 25 && bucle < 0; k += 1) {
          if (huella[k] != huella[fin]) continue;
          int ok = 1; for (int j = 1; j < V; j++) if (huella[k + j] != huella[fin + j]) { ok = 0; break; }
          if (ok) bucle = fin;   // la repetición empieza en «fin»: la canción dura hasta ahí
        }
        if (bucle >= 0) { frames = bucle; motivo = 2; break; }
      }
    }
    // [duración en décimas de segundo, 1 si suena] ; motivo: 1 fin, 2 bucle, 3 silencio, 0 tope
    printf("%s[%d,%d,%d]", t ? "," : "", frames * 10 / 50, sonando >= 100 ? 1 : 0, motivo);
  }
  printf("]}\n");
  return 0;
}
