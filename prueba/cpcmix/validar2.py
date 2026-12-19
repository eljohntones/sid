import re, pathlib, json, unicodedata, sys, numpy as np
sys.path.insert(0, "."); from comparar import notas
norm = lambda s: re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFD", s).encode("ascii","ignore").decode().lower()).strip()
mapa = json.load(open("mapa.json"))
N = 2000
def semis(p):
    a = np.array(notas(p, N), dtype=float)
    with np.errstate(divide="ignore"):
        s = np.where(a > 0, np.round(12 * np.log2(1e6 / (16 * np.maximum(a, 1)) / 440) + 69), 0)
    return np.sort(s, axis=1)          # sin importar en qué canal suene cada nota
def parecido(a, b, maxoff=1500):
    best = 0
    for off in range(-maxoff, maxoff + 1, 1):
        if off >= 0: x, y = a[off:], b[:len(a) - off]
        else: x, y = a[:off], b[-off:len(a)]
        n = min(len(x), len(y))
        if n < 300: continue
        x, y = x[:n], y[:n]
        activos = (x.sum(1) > 0) | (y.sum(1) > 0)
        if activos.sum() < 100: continue
        ok = (np.abs(x - y) <= 1).all(1) & activos
        best = max(best, ok.sum() / activos.sum())
    return best
res = []
for y in sorted(pathlib.Path("/home/claude/sid/prueba/ym").glob("*.[yY][mM]")):
    k = norm(re.sub(r"\s*\([^()]*\)", "", re.sub(r"\s*-\s*(musique|intro|theme).*$", "", y.stem, flags=re.I)))
    if k not in mapa: continue
    st = pathlib.Path(mapa[k][0]).stem.upper()
    temas = sorted(pathlib.Path("salida").glob(st + "_*.ym"), key=lambda p: p.name)
    temas = [t for t in temas if re.fullmatch(re.escape(st) + r"_\d+", t.stem)]
    if not temas: continue
    ref = semis(y); s = max(parecido(semis(t), ref) for t in temas)
    res.append((y.stem, s)); print(f"{y.stem[:30]:30} {s:.0%}", flush=True)
v = [s for _, s in res]
print("comparadas:", len(v), "| ≥90 %:", sum(s >= .9 for s in v), "| 70–90 %:", sum(.7 <= s < .9 for s in v), "| <70 %:", sum(s < .7 for s in v))
json.dump(res, open("validacion.json", "w"))
