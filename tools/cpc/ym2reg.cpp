// Convierte un archivo YM (comprimido o no) en una secuencia de registros del AY:
// 16 bytes por fotograma a 50 Hz; el registro 13 vale 0xFF si no reinicia la envolvente.
// Usa la biblioteca ST-Sound de Arnaud Carré (licencia BSD) para leerlo.
// uso: ym2reg entrada.ym salida.reg  -> imprime {"frames":n,"nombre":"...","autor":"...","hz":50}
#include <cstdio>
#include <cstring>
#include "StSoundLibrary.h"
#include "YmMusic.h"
int main(int argc, char **argv) {
  CYmMusic *m = (CYmMusic *)ymMusicCreate();
  if (!ymMusicLoad(m, argv[1])) { printf("{\"error\":\"%s\"}\n", ymMusicGetLastError(m)); return 1; }
  ymMusicInfo_t info; ymMusicGetInfo(m, &info);
  int n = m->GetNbFrame(), inc = m->GetStreamInc(); const ymu8 *d = m->GetDataStream();
  if (!d || inc < 14) { printf("{\"error\":\"formato\"}\n"); return 1; }
  FILE *o = fopen(argv[2], "wb"); unsigned char f[16];
  for (int i = 0; i < n; i++) { memset(f, 0, 16); memcpy(f, d + i * inc, 14); fwrite(f, 1, 16, o); }
  fclose(o);
  auto js = [](const char *s) { for (; s && *s; s++) { unsigned char c = *s; if (c == '"' || c == '\\') putchar('\\'); if (c >= 32 && c < 127) putchar(c); } };
  printf("{\"frames\":%d,\"hz\":%d,\"nombre\":\"", n, 50); js(info.pSongName); printf("\",\"autor\":\""); js(info.pSongAuthor); printf("\"}\n");
  return 0;
}
