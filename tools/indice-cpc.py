#!/usr/bin/env python3
"""Crea el catálogo del Amstrad CPC del reproductor (carpeta cpc/).

Fuentes:
- CPCMix (github.com/cpcepower/CPCMix): músicas extraídas de juegos y demos. Se tocan
  en directo en el navegador desde su repositorio; aquí solo se mide cuántos temas
  tiene cada una, cuáles suenan y cuánto dura cada tema (con tools/cpc/cpcnativo).
- YM de Genesis8bit (cpcmuseu.zip y cpctune.zip): solo los juegos que CPCMix no
  tiene. Se guardan como secuencias de registros en cpc/ym/ (tools/cpc/ym2reg).
- tools/cpc/khinsider.json: las 3.348 grabaciones MP3 del álbum «The Complete Amstrad
  Tunes» de KHInsider, sacado de la página del álbum guardada desde el navegador.
- Lista de archivos de libretro-thumbnails/Amstrad_-_CPC: carátulas.

Uso:
  python3 tools/indice-cpc.py --cpcmix DIR --nativo BIN --ym DIR --ym2reg BIN --libretro lista.txt
"""
import argparse, gzip, json, os, re, subprocess, unicodedata, collections
from concurrent.futures import ThreadPoolExecutor

ROMANOS = {"ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6"}
ARTICULOS = r"(the|la|el|los|las|le|les|l)"
def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    return re.sub(r"[^a-z0-9]+", " ", "".join(c for c in s if unicodedata.category(c) != "Mn").lower()).strip()
def clave(s):
    """La misma que claveCpc() en app.js: sin acentos, artículos ni signos."""
    s = norm((s or "").replace("&", " and ").replace("'", ""))
    s = re.sub(r"^" + ARTICULOS + r" |\s" + ARTICULOS + r"$", "", s).strip()
    return " ".join(ROMANOS.get(w, w) for w in s.split())
def compacta(s):
    """Clave de carátula (igual que portadaCpc() en app.js): clave() sin espacios."""
    return clave(s).replace(" ", "")
def variantes(t):
    v = [t]
    if " - " in t: v.append(t.split(" - ")[0])
    v.append(re.sub(r"\s+(part|parte)\s*\d+$", "", t, flags=re.I))
    return [compacta(x) for x in v if x]
def persona(s):
    return re.sub(r"\b([A-Z])\.(?=[A-Z][a-z])", r"\1. ", (s or "").strip())

def partes_nombre(nombre):
    """«Título (año)(editora)(música)(extra)» -> dict."""
    grupos = re.findall(r"\(([^()]*)\)", nombre)
    titulo = re.sub(r"\s*\([^()]*\)", "", nombre).strip()
    anyo = next((g for g in grupos if re.fullmatch(r"(19|20)\d\d", g.strip())), "")
    resto = [g.strip() for g in grupos if g.strip() != anyo]
    return {"titulo": titulo, "anyo": anyo, "editora": resto[0] if resto else "",
            "musica": persona(resto[1]) if len(resto) > 1 else "", "extra": resto[2] if len(resto) > 2 else ""}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cpcmix", required=True); ap.add_argument("--nativo", required=True)
    ap.add_argument("--ym"); ap.add_argument("--ym2reg"); ap.add_argument("--libretro")
    ap.add_argument("--salida", default="cpc")
    a = ap.parse_args()
    os.makedirs(os.path.join(a.salida, "ym"), exist_ok=True)
    commit = subprocess.run(["git", "-C", a.cpcmix, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()

    # 1. CPCMix: nombre de cada música (del .asm) y su binario.
    bins = {}
    for raiz, _, archivos in os.walk(os.path.join(a.cpcmix, "BIN")):
        for f in archivos:
            if f.upper().endswith(".BIN"): bins[f.upper()] = os.path.relpath(os.path.join(raiz, f), os.path.join(a.cpcmix, "BIN"))
    musicas = []
    for carpeta in ("ASM", "NEED_SYSTEM_VECTOR", "BASIC"):
        for raiz, _, archivos in os.walk(os.path.join(a.cpcmix, carpeta)):
            for f in sorted(archivos):
                if not f.endswith(".asm"): continue
                txt = open(os.path.join(raiz, f), encoding="latin-1").read()
                m = re.search(r'write "([^"]+\.BIN)"', txt, re.I)
                if m and m.group(1).upper() in bins:
                    musicas.append(dict(partes_nombre(f[:-4]), bin=bins[m.group(1).upper()]))
    def medir(mu):
        r = subprocess.run([a.nativo, os.path.join(a.cpcmix, "BIN", mu["bin"])], capture_output=True, text=True, timeout=600)
        try: j = json.loads(r.stdout)
        except Exception: return mu, []
        # Sin final ni repetición en 10 minutos: 3 minutos, como los SID sin duración conocida.
        return mu, [[i, 1800 if t[0] >= 6000 else t[0]] for i, t in enumerate(j.get("temas", [])) if t[1] and t[0] >= 20]
    with ThreadPoolExecutor(os.cpu_count()) as ex:
        medidas = list(ex.map(medir, musicas))
    emulados = []
    for mu, temas in medidas:
        if temas: emulados.append({"id": mu["bin"].replace(os.sep, "/"), **{k: mu[k] for k in ("titulo", "anyo", "editora", "musica", "extra")}, "temas": temas})
    print("CPCMix:", len(musicas), "músicas,", len(emulados), "con algún tema que suena")

    # 2. YM de Genesis8bit que no estén en CPCMix.
    claves_mix = {clave(e["titulo"]) for e in emulados}
    if a.ym and a.ym2reg:
        prefijos = sorted(claves_mix)
        def en_mix(k):
            return k in claves_mix or any(c.startswith(k + " ") or k.startswith(c + " ") for c in prefijos if c[:3] == k[:3])
        for fb in sorted(os.listdir(a.ym)):
            f = fb.encode("utf-8", "surrogateescape").decode("cp437") if any("\udc80" <= ch <= "\udcff" for ch in fb) else fb
            if not f.lower().endswith(".ym"): continue
            base = re.sub(r"\s*-\s*(musique|intro|theme|main part).*$", "", f[:-3], flags=re.I)
            base = re.sub(r"^BSC - ", "", re.sub(r"\s*\((remix version|version \d+|fort|palace software)\)", "", base, flags=re.I))
            if en_mix(clave(base)): continue
            slug = re.sub(r"[^a-z0-9]+", "-", norm(f[:-3])).strip("-")
            reg = os.path.join(a.salida, "ym", slug + ".reg")
            r = subprocess.run([a.ym2reg, os.path.join(a.ym, fb), reg], capture_output=True, text=True)
            try: j = json.loads(r.stdout)
            except Exception: continue
            if "error" in j or j["frames"] < 100:
                if os.path.exists(reg): os.remove(reg)
                continue
            # Comprimido: el navegador lo descomprime con DecompressionStream("gzip").
            datos = open(reg, "rb").read(); os.remove(reg)
            with open(reg + ".gz", "wb") as fz, gzip.GzipFile(fileobj=fz, mode="wb", compresslevel=9, mtime=0) as g: g.write(datos)
            nombre = j["nombre"] if j["nombre"] and j["nombre"].lower() not in ("unknown", "untitled") else f[:-3]
            emulados.append({"id": "ym/" + slug + ".reg.gz", "titulo": base.strip(), "subtitulo": nombre if norm(nombre) != norm(base) else "",
                             "anyo": "", "editora": "", "musica": persona(j["autor"]) if j["autor"].lower() not in ("unknown", "?", "") else "",
                             "extra": "", "temas": [[0, j["frames"] * 10 // 50]]})
        print("YM extra:", sum(1 for e in emulados if e["id"].startswith("ym/")))

    # 3. KHInsider: enlace a la grabación de cada juego; los que no tienen emulación van aparte.
    khi = json.load(open(os.path.join(os.path.dirname(__file__), "cpc", "khinsider.json")))
    pistas = [[k["u"], k["d"], k["p"]] for k in khi]
    por_clave = collections.defaultdict(list)
    for e in emulados: por_clave[clave(e["titulo"])].append(e)
    juegos = collections.OrderedDict()
    for i, k in enumerate(khi): juegos.setdefault((k["j"], k["a"]), []).append(i)
    grabaciones = []
    for (j, anyo), idx in juegos.items():
        k0 = khi[idx[0]]; cands = por_clave.get(clave(j)) or (por_clave.get(clave(j.split(" - ")[0])) if " - " in j else None)
        if cands:
            e = next((c for c in cands if c["anyo"] == anyo), cands[0])
            e.setdefault("khi", []).extend(idx)
            for campo, val in (("anyo", anyo), ("editora", k0["x"][0] if k0["x"] else ""), ("musica", persona(k0["x"][1]) if len(k0["x"]) > 1 else "")):
                if not e.get(campo) and val: e[campo] = val
        else:
            grabaciones.append({"titulo": j, "anyo": anyo, "editora": k0["x"][0] if k0["x"] else "",
                                "musica": persona(k0["x"][1]) if len(k0["x"]) > 1 else "", "extra": ", ".join(k0["x"][2:]), "khi": idx})
    print("Grabaciones solo en KHInsider:", len(grabaciones), "juegos")

    # 4. Catálogo compacto: listas en vez de objetos.
    cat = {"v": 1, "cpcmix": f"https://raw.githubusercontent.com/cpcepower/CPCMix/{commit}/BIN/",
           "khinsider": "https://downloads.khinsider.com/game-soundtracks/album/the-complete-amstrad-tunes-gamerip-1984-to-1994/",
           "campos": ["id", "titulo", "anyo", "editora", "musica", "extra", "temas [n, décimas]", "pistas KHInsider", "subtitulo"],
           "emulados": [[e["id"], e["titulo"], e["anyo"], e["editora"], e["musica"], e["extra"], e["temas"], e.get("khi", []), e.get("subtitulo", "")]
                        for e in sorted(emulados, key=lambda e: norm(e["titulo"]))],
           "grabaciones": [[g["titulo"], g["anyo"], g["editora"], g["musica"], g["extra"], g["khi"]] for g in sorted(grabaciones, key=lambda g: norm(g["titulo"]))],
           "pistas": pistas}
    json.dump(cat, open(os.path.join(a.salida, "catalogo.json"), "w"), ensure_ascii=False, separators=(",", ":"))

    # 5. Carátulas, pantallas de título y capturas de libretro-thumbnails.
    if a.libretro:
        juegos_lt = {}
        for linea in open(a.libretro, encoding="utf-8"):
            m = re.match(r"^(Named_Boxarts|Named_Titles|Named_Snaps)/(.+)\.png$", linea.strip())
            if not m: continue
            tipo, nombre = m.groups()
            base = re.split(r"\s+\(|\s*\[", nombre, maxsplit=1)[0]
            malo = 5 if re.search(r"\[|cr |hack|budget|compilation|kixx|hit squad|alt|beta|proto|demo", nombre, re.I) else 0
            for k in {compacta(base), compacta(base.split(" - ")[0]) if " - " in base else ""} - {""}:
                g = juegos_lt.setdefault(k, {}); puntos = malo + (0 if k == compacta(base) else 3) + len(nombre) / 1000
                if tipo not in g or puntos < g[tipo][1]: g[tipo] = (nombre, puntos)
        port = {k: [v.get(t, ("",))[0] for t in ("Named_Boxarts", "Named_Titles", "Named_Snaps")] for k, v in sorted(juegos_lt.items())}
        json.dump({"fuente": "libretro-thumbnails/Amstrad_-_CPC", "juegos": port}, open(os.path.join(a.salida, "portadas.json"), "w"), ensure_ascii=False, separators=(",", ":"))
        con = sum(1 for e in emulados if any(k in port for k in variantes(e["titulo"])))
        print("Carátulas:", len(port), "juegos en libretro;", con, "de", len(emulados), "emulados tienen imagen")

main()
