#!/usr/bin/env python3
"""Crea cabeceras.json: año, editora y título de cada SID de la HVSC.

Cada archivo SID lleva una cabecera con su título, autor y «released» (año y
editora). La app la necesita para explorar por año o por editora y para la
radio con filtros, sin tener que descargar miles de temas.

Uso:
  python3 tools/indice-cabeceras.py RUTA/A/C64Music > cabeceras.json
  python3 tools/indice-cabeceras.py --remoto > cabeceras.json   (lee las cabeceras
      de la web de la HVSC, tema a tema; más lento, solo si falla la descarga completa)
"""
import concurrent.futures, json, os, re, sys, urllib.parse, urllib.request

HVSC = "https://www.hvsc.c64.org/download/C64Music"
UA = {"User-Agent": "eljohntones-sid-indice/1.0 (+https://github.com/eljohntones/sid)"}

def cadena(b, o):
    s = b[o:o + 32].split(b"\0", 1)[0]
    return s.decode("cp1252", "replace").strip()

def cabecera(b):
    if len(b) < 0x76 or b[:4] not in (b"PSID", b"RSID"):
        return None
    return cadena(b, 0x16), cadena(b, 0x36), cadena(b, 0x56)

def titulo_archivo(ruta):
    return re.sub(r"\.sid$", "", ruta.rsplit("/", 1)[-1], flags=re.I).replace("_", " ")

def anotar(salida, ruta, cab):
    if not cab:
        return
    titulo, _autor, publicado = cab
    carpeta, archivo = ruta.rsplit("/", 1)
    dato = [publicado]
    if titulo and titulo.lower() != titulo_archivo(ruta).lower():
        dato.append(titulo)
    salida.setdefault(carpeta + "/", {})[archivo] = dato

def desde_carpeta(raiz):
    salida = {}
    for base, _dirs, archivos in os.walk(raiz):
        for a in archivos:
            if not a.lower().endswith(".sid"):
                continue
            completo = os.path.join(base, a)
            with open(completo, "rb") as f:
                b = f.read(0x76)
            ruta = "/" + os.path.relpath(completo, raiz).replace(os.sep, "/")
            anotar(salida, ruta, cabecera(b))
    return salida

def desde_web():
    with urllib.request.urlopen(urllib.request.Request(HVSC + "/DOCUMENTS/Songlengths.md5", headers=UA), timeout=60) as r:
        rutas = [l[2:].strip() for l in r.read().decode("latin-1").splitlines() if l.startswith("; /")]
    def leer(ruta):
        url = HVSC + urllib.parse.quote(ruta)
        req = urllib.request.Request(url, headers=dict(UA, Range="bytes=0-117"))
        for _ in range(3):
            try:
                with urllib.request.urlopen(req, timeout=30) as r:
                    return ruta, cabecera(r.read(0x76))
            except Exception:
                pass
        return ruta, None
    salida = {}
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        for ruta, cab in ex.map(leer, rutas):
            anotar(salida, ruta, cab)
    return salida

def main():
    datos = desde_web() if sys.argv[1:] == ["--remoto"] else desde_carpeta(sys.argv[1])
    total = sum(len(v) for v in datos.values())
    if total < 1000:
        sys.exit("Demasiados pocos temas (%d): algo ha fallado." % total)
    json.dump({"temas": total, "d": {k: dict(sorted(v.items())) for k, v in sorted(datos.items())}}, sys.stdout, ensure_ascii=False, separators=(",", ":"))

main()
