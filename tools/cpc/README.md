# Motor y catálogo del Amstrad CPC

- `cpc.c`: motor de sonido. Ejecuta las músicas de [CPCMix](https://github.com/cpcepower/CPCMix) en un Z80 emulado ([superzazu/z80](https://github.com/superzazu/z80), MIT, con OUTI/OUTD corregidos para que B baje antes de usar el puerto) y genera el sonido del chip AY con [ayumi](https://github.com/true-grue/ayumi) (MIT). También toca secuencias de registros (los YM de Genesis8bit convertidos).
- El flujo `.github/workflows/cpc-motor.yml` lo compila a WebAssembly en `vendor/cpc/` cada vez que cambia.
- `cpcnativo.c`: la misma emulación para el ordenador; la usa `tools/indice-cpc.py` para medir los temas.
- `ym2reg.cpp`: convierte un YM en secuencia de registros con ST-Sound (Arnaud Carré, BSD).
- `khinsider.json`: las 3.348 grabaciones de «The Complete Amstrad Tunes» de KHInsider (título, juego, año, editora, música, duración y enlace), sacadas de la página del álbum guardada desde el navegador, porque la web no deja leerla de forma automática.

Para rehacer el catálogo (`cpc/`):

```
gcc -O2 -o cpcnativo tools/cpc/cpcnativo.c tools/cpc/cpc.c tools/cpc/z80.c tools/cpc/ayumi.c -lm
git clone --depth 1 https://github.com/cpcepower/CPCMix
git clone --filter=blob:none --no-checkout --depth 1 https://github.com/libretro-thumbnails/Amstrad_-_CPC lt
git -C lt ls-tree -r --name-only HEAD > libretro.txt
python3 tools/indice-cpc.py --cpcmix CPCMix --nativo ./cpcnativo --ym carpeta-con-los-ym --ym2reg ./ym2reg --libretro libretro.txt
```
