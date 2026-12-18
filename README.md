# Reproductor SID

Música del Commodore 64 sonando como en el chip SID original, en el navegador y como app instalable en el ordenador o el móvil.

No reproduce grabaciones: ejecuta el código de cada tema dentro de una emulación del C64 y de su chip de sonido con [libsidplayfp](https://github.com/libsidplayfp/libsidplayfp), compilado a WebAssembly por [libsidplayfp-wasm](https://github.com/chrisgleissner/libsidplayfp-wasm) (versión 1.1.1).

- **Catálogo:** los más de 61.000 temas de la [High Voltage SID Collection](https://www.hvsc.c64.org/). Al abrirse descarga su lista de temas y duraciones (`Songlengths.md5`) y la guarda para la próxima vez.
- **Temas:** se descargan uno a uno de la web oficial de la HVSC al reproducirlos y se quedan guardados en el dispositivo.
- **Compositor original:** con la lista STIL de la HVSC (`STIL.txt`), busca qué temas del C64 versionan canciones de otros autores (Jarre, Vangelis, Bach…) y explóralos por compositor.
- **Ficha del juego** (se puede desactivar en ajustes): carátula y pantalla de título de la versión de C64, de [libretro-thumbnails](https://github.com/libretro-thumbnails/Commodore_-_64) (índice en `portadas.json`, que se regenera con `tools/indice-portadas.py`); año, editora y desarrolladora de Wikipedia y Wikidata, además del año, la editora y las notas de la STIL que trae la HVSC. En pantallas anchas va en una columna a la derecha; en el móvil, tocando el tema que suena.
- **Buscar** por título, músico o juego, con los resultados en tres grupos: originales con la palabra en el título (del más antiguo al más reciente), versiones y remixes, y otras coincidencias. Cada tema muestra el año y la editora o grupo de su cabecera; **Explorar** las carpetas de la colección; **Favoritos**; **Mis archivos** para abrir .sid propios; 🎲 para un tema al azar.
- Subtemas, salto a cualquier punto, chip 6581 u 8580, y emulación fiel (reSIDfp) o ligera (SIDLite) para móviles lentos.
- En el móvil sigue sonando con la pantalla apagada y se controla desde la pantalla de bloqueo.

Los favoritos se guardan en cada dispositivo.

## Licencia

GPL v2 (ver `LICENSE`), la misma que libsidplayfp. El motor está en `vendor/libsidplayfp/` con sus avisos de licencia. Los temas de la HVSC tienen los derechos de sus autores; esta app no los aloja, los pide a la web oficial de la colección.
