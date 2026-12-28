# Reproductor SID

Música del Commodore 64 sonando como en el chip SID original, en el navegador y como app instalable en el ordenador o el móvil: https://eljohntones.github.io/sid/

No reproduce grabaciones: ejecuta el código de cada tema dentro de una emulación del C64 y de su chip de sonido con [libsidplayfp](https://github.com/libsidplayfp/libsidplayfp), compilado a WebAssembly por [libsidplayfp-wasm](https://github.com/chrisgleissner/libsidplayfp-wasm) (versión 1.1.1). El sonido se genera directamente a la frecuencia del dispositivo.

## Amstrad CPC

El botón **CPC** de la cabecera cambia a la música del Amstrad CPC, con las mismas funciones:

- **Emulada:** las músicas de [CPCMix](https://github.com/cpcepower/CPCMix) (Megachur) se descargan de su repositorio al reproducirlas y se tocan con un motor propio (`tools/cpc`, compilado a WebAssembly en `vendor/cpc` por el flujo «Motor del Amstrad»): un Z80 ([superzazu/z80](https://github.com/superzazu/z80)) ejecuta el programa original y [ayumi](https://github.com/true-grue/ayumi) genera el sonido del chip AY-3-8912. Unos 170 juegos que CPCMix no tiene salen de la colección YM de CPCMuseum (Genesis8bit), guardados en `cpc/ym/` como secuencias de registros comprimidas.
- **Grabaciones:** para los juegos sin versión emulable, enlaces a la canción concreta del álbum «The Complete Amstrad Tunes» de [KHInsider](https://downloads.khinsider.com/game-soundtracks/album/the-complete-amstrad-tunes-gamerip-1984-to-1994), que se abren en su web.
- **Fichas:** carátulas, pantallas y capturas de [libretro-thumbnails/Amstrad_-_CPC](https://github.com/libretro-thumbnails/Amstrad_-_CPC) y datos de Wikipedia y Wikidata.
- El catálogo (`cpc/catalogo.json`, `cpc/portadas.json`) lo crea `tools/indice-cpc.py`; cómo rehacerlo está en `tools/cpc/README.md`.

## Componer

La pestaña **♫ Componer** (junto a C64 y CPC) muestra `componer.html` dentro de un marco (`?dentro=1`; también funciona como página suelta), el modo guiado de un tracker de chipmusic: rejilla de notas, instrumentos de fábrica, efectos con nombre, escalas, plantillas por estilo y lecciones. Compone para el Commodore 64 (SID 6581/8580), el chip AY/YM (Amstrad CPC, ZX Spectrum 128, Atari ST) y la Game Boy.

- **Motor** (`tools/tracker`, compilado a WebAssembly en `vendor/tracker` por el flujo «Motor del tracker»): [reSIDfp](https://github.com/libsidplayfp/libresidfp), [ayumi](https://github.com/true-grue/ayumi) y la APU de la Game Boy de [game-music-emu](https://github.com/libgme/game-music-emu), a los que se les escriben registros uno a uno.
- **Secuenciador** (`tracker/secuenciador.js`): en cada fotograma convierte notas, instrumentos (tablas de onda, volumen, tono, pulso y filtro) y efectos (vibrato, deslizar, arpegio, reinicio duro del SID) en escrituras de registros, como el programa de música de la máquina.
- **Audio** (`worker-tracker.js` y `tracker/salida.js`): el worker genera trozos de 512 muestras que pide un AudioWorklet, para que las notas tocadas a mano suenen enseguida.
- **Modo tracker** (`componer-tracker.js`): la misma canción como en un tracker clásico. Rejilla con nota, instrumento, volumen y dos efectos por voz (comandos 0, 1, 2, 3, 4, 9, B, D, F, G, K y S), orden con un patrón por voz, selección (copiar, pegar, transponer, interpolar, invertir, escalar volumen), editor de tablas de instrumento, groove, PAL/NTSC y teclado MIDI. El formato de canción es la versión 2 (`patrones` por voz y `orden`); las canciones de la versión 1 se convierten solas (`migrar` en `tracker/secuenciador.js`).
- **Generador** (`tracker/generador.js`): «🎲 Generar» compone una canción a partir de estilo, tipo de sonido, duración y ajustes opcionales (máquina, batería, velocidad, cantidad de notas, tono y escala). Trabaja por frases: rueda de acordes, motivo que se repite con cambios y cierre en la tónica. Devuelve una canción normal del formato 2; a partir de 3 minutos va por actos, con partes nuevas; hasta 10 segundos hace un jingle (`hacerJingle`: secciones de 16 filas, tempo ajustado a la duración y remate dentro del tiempo; `jingle: true` recorta la cola del WAV); con la misma `semilla` y los mismos parámetros sale la misma.
- **En el reproductor** (fase 4): tus canciones son rutas `mis:<id>` que toca `worker-cancion.js` (mismo protocolo que `worker.js`: load, render, seek y wav). Salen en Mis listas → Mis canciones y en Buscar; ✎ las abre en Componer y «Escuchar en el reproductor» hace el camino inverso (mensajes entre la página y el marco). `tracker/compartir.js` reúne el guardado y los enlaces `#c=`.
- **¿Cómo está hecho?** (`rayos.js`): los motores entregan los registros del chip fotograma a fotograma (`regsF`), y el reproductor describe con palabras lo que hace cada voz (papel, notas, onda, arpegios, vibrato, deslizamientos, pulso, filtro, zumbador, batería).
- **Guía**: `guia-componer.html`, la guía completa de Componer y de la chipmusic; `ayuda.html` resume Componer y enlaza a ella.
- Las canciones se guardan en el navegador (`componer:canciones`) y, con cuenta, en Firestore (`users/{uid}/sid/canciones`). Se comparten con un enlace que lleva la canción comprimida y se exportan a WAV o a un archivo `.componer.json`.

## Qué hace

La guía para quien empieza está en la propia app (botón **?** de la cabecera, `ayuda.html`).

**Escuchar**
- Los más de 61.000 temas de la [High Voltage SID Collection](https://www.hvsc.c64.org/), descargados uno a uno de su web al reproducirlos y guardados en el dispositivo.
- Subtemas, salto a cualquier punto, chip 6581 u 8580, curva del filtro del 6581 y emulación fiel (reSIDfp) o ligera (SIDLite).
- Al reproducir seguido, puede continuar con los demás temas del mismo archivo y saltarse los más cortos que el límite elegido (sintonías de «game over» o de récords).
- **Radio:** temas al azar sin parar, filtrando por músico, década, editora o grupo, solo originales o sin demos.
- **Voces:** silenciar cada una de las tres voces del SID, con su nota y su forma de onda, y un osciloscopio.
- Temporizador de apagado (con fundido) o al acabar el tema.
- En el móvil sigue sonando con la pantalla apagada y se controla desde la pantalla de bloqueo.

**Descubrir**
- **Buscar** por título, músico o juego, con los resultados en tres grupos: originales con la palabra en el título (del más antiguo al más reciente), versiones y remixes, y otras coincidencias.
- **Versiones** (botón junto al buscador): con la lista STIL de la HVSC (`STIL.txt`), qué temas del C64 versionan canciones de otros autores (Jarre, Vangelis, Bach…).
- **Explorar** las carpetas de la colección, por año, por editora o grupo y por versiones (los autores originales que se versionaron en el C64).
- **Ficha del músico** al entrar en su carpeta: biografía de Wikipedia, años, editoras, carátulas de sus juegos y enlaces a Remix64 y CSDb.
- **Ficha del juego** (se puede desactivar): carátula y pantalla de título de la versión de C64, de [libretro-thumbnails](https://github.com/libretro-thumbnails/Commodore_-_64); año, editora y desarrolladora de Wikipedia y Wikidata; notas de la STIL; enlaces a SLAY Radio (remixes), DeepSID y CSDb.

**Guardar y compartir**
- **Mis listas:** favoritos, historial y listas propias (crear, renombrar, ordenar arrastrando, borrar), que se exportan e importan en `.m3u`.
- **Compartir** un tema con un enlace que lo abre directamente.
- **Exportar a WAV** (estéreo, 44,1 kHz, 16 bits, sin compresión).
- **Guardar a un músico entero** para escucharlo sin conexión; ver cuánto ocupa lo guardado y borrar solo las canciones.
- **Sincronizar** favoritos, listas e historial entre dispositivos con Firebase. Usa la configuración y la sesión de Marasmo si están en el mismo navegador; si no, se pega la configuración en ajustes (o se rellena `FIREBASE` en `app.js`). Los datos van a `users/<uid>/sid/datos`.

## Archivos generados

- `portadas.json`: índice de carátulas de C64, creado con `tools/indice-portadas.py` a partir de la lista de archivos de libretro-thumbnails.
- `cabeceras.json`: año, editora y título de cada tema de la HVSC. Lo crea cada mes GitHub Actions (`.github/workflows/indice.yml`) con `tools/indice-cabeceras.py`.

## APK de Android

`android/` es una Trusted Web Activity como la del Teleprompter. Para compilarla, guarda en *Settings › Secrets and variables › Actions* los secretos `ANDROID_KEYSTORE_BASE64` y `ANDROID_KEYSTORE_PASSWORD` (y `ANDROID_KEY_ALIAS` si el alias no es `teleprompter`) y lanza *Actions › APK de Android › Run workflow*. El APK aparece en *Releases*.

## Licencia

GPL v2 (ver `LICENSE`), la misma que libsidplayfp. El motor está en `vendor/libsidplayfp/` con sus avisos de licencia; el de Componer, en `vendor/tracker/` con los de reSIDfp (GPL v2+), game-music-emu (LGPL 2.1+) y ayumi (MIT). Los temas de la HVSC tienen los derechos de sus autores; esta app no los aloja, los pide a la web oficial de la colección.
