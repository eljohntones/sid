#!/usr/bin/env python3
"""Crea portadas.json: índice de carátulas y pantallas de título de C64.

Lee la lista de archivos del repositorio libretro-thumbnails/Commodore_-_64
(git ls-tree -r --name-only HEAD > lista.txt) y agrupa cada juego por un
nombre normalizado igual al que usa app.js (claveJuego).

Uso: python3 tools/indice-portadas.py lista.txt > portadas.json
"""
import json, re, sys, unicodedata

ROMANOS = {"ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6"}

def clave(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower().replace("&", " and ")
    s = re.sub(r"^the\s+|,\s*the$", "", s.strip())
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return " ".join(ROMANOS.get(w, w) for w in s.split())

def nota(etiquetas):
    """Cuanto menor, mejor: Europa primero, sin reediciones ni recopilatorios."""
    e = " ".join(etiquetas).lower()
    n = 0 if "(europe)" in e else 1 if "usa, europe" in e or "europe, usa" in e else 2 if "(usa)" in e else 3
    if re.search(r"budget|compilation|sizzlers|hit squad|kixx|alt|rev |beta|proto|demo|sample", e): n += 10
    return n + len(etiquetas) * 0.1

def main():
    juegos = {}
    for linea in open(sys.argv[1], encoding="utf-8"):
        linea = linea.strip()
        if linea.startswith('"'):
            continue
        m = re.match(r"^(Named_Boxarts|Named_Titles)/(.+)\.png$", linea)
        if not m:
            continue
        tipo, nombre = m.groups()
        base = re.split(r"\s+\(", nombre, maxsplit=1)[0]
        etiquetas = re.findall(r"\([^)]*\)", nombre)
        claves = {clave(base)}
        if " - " in base:
            claves.add(clave(base.split(" - ")[0]))
        for k in claves:
            if not k:
                continue
            g = juegos.setdefault(k, {})
            actual = g.get(tipo)
            principal = k == clave(base)
            puntos = nota(etiquetas) + (0 if principal else 5)
            if not actual or puntos < actual[1]:
                g[tipo] = (nombre, puntos)
    salida = {k: [v.get("Named_Boxarts", ("",))[0], v.get("Named_Titles", ("",))[0]] for k, v in sorted(juegos.items())}
    json.dump({"fuente": "libretro-thumbnails/Commodore_-_64", "juegos": salida}, sys.stdout, ensure_ascii=False, separators=(",", ":"))

main()
