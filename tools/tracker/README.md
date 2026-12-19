# Motor del tracker («Componer»)

`motor.cpp` reúne tres emuladores de chips de sonido a los que se les escriben registros
uno a uno, y los compila a WebAssembly (workflow «Motor del tracker» → `vendor/tracker/`).

| Chip | Emulador | Licencia | Carpeta |
| --- | --- | --- | --- |
| SID 6581/8580 (Commodore 64) | [reSIDfp](https://github.com/libsidplayfp/libresidfp) | GPLv2+ | `residfp/` |
| AY-3-8910/8912 y YM2149 (Amstrad CPC, ZX Spectrum, Atari ST) | [ayumi](https://github.com/true-grue/ayumi) | MIT | `../cpc/ayumi.c` |
| APU de la Game Boy | [game-music-emu](https://github.com/libgme/game-music-emu) (`Gb_Apu`, `Blip_Buffer`) | LGPL 2.1+ | `gme/` |

Cambio respecto a los originales: reSIDfp calcula las tablas de los filtros en hilos y el
navegador no los tiene, así que `FilterModelConfig6581.cpp` y `FilterModelConfig8580.cpp`
las calculan una detrás de otra.

Para probarlo en el ordenador:

    g++ -O2 -std=c++17 -Itools/tracker -Itools/tracker/residfp -Itools/tracker/gme prueba.cpp \
      tools/tracker/motor.cpp tools/tracker/residfp/*.cpp tools/tracker/residfp/resample/SincResampler.cpp \
      tools/tracker/gme/*.cpp -x c tools/cpc/ayumi.c
