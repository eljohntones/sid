import subprocess, json, pathlib, struct, os, re
from multiprocessing import Pool
BIN = pathlib.Path("/home/claude/cpcepower/cpcmix/BIN")
def regs(p):
    d = p.read_bytes(); nf = struct.unpack(">I", d[12:16])[0]
    i = d.index(b"(Megachur)\0") + 11
    return nf, [d[i + r * nf:i + (r + 1) * nf] for r in range(14)]
def uno(path):
    info = json.loads(subprocess.run(["./cpc2ym", str(path), "info"], capture_output=True, text=True).stdout or '{"error":"?"}')
    if "error" in info: return [{"f": path.name, "estado": "cabecera"}]
    res = []
    temas = range(info["t0"], max(info["t0"], info["t1"]) + 1)
    for t in list(temas)[:20]:
        out = f"salida/{path.stem}_{t}.ym"
        try:
            r = subprocess.run(["./cpc2ym", str(path), str(t), out, "60"], capture_output=True, text=True, timeout=120)
            j = json.loads(r.stdout)
        except Exception as e:
            res.append({"f": path.name, "t": t, "estado": "cuelga"}); continue
        if "error" in j: res.append({"f": path.name, "t": t, "estado": j["error"], "sistema": info["sistema"]}); continue
        nf, R = regs(pathlib.Path(out))
        variedad = len(set(zip(*[R[r] for r in range(11)])))
        estado = "suena" if j["sonando"] >= 100 and variedad >= 20 else "silencio" if j["sonando"] < 100 else "plano"
        if j["motivo"] == 2: estado = "cuelga_play"
        res.append({"f": path.name, "t": t, "estado": estado, "sistema": info["sistema"], "frames": nf, "motivo": j["motivo"], "var": variedad})
        if estado != "suena": os.remove(out)
    return res
if __name__ == "__main__":
    files = sorted(BIN.rglob("*.BIN"))
    with Pool(os.cpu_count()) as p: todo = [x for r in p.imap_unordered(uno, files, chunksize=8) for x in r]
    json.dump(todo, open("lote.json", "w"))
    import collections
    print("músicas:", len(files), "| temas probados:", len(todo))
    print(collections.Counter(x["estado"] for x in todo))
    porm = collections.defaultdict(list)
    for x in todo: porm[x["f"]].append(x["estado"])
    print("músicas con al menos un tema que suena:", sum(1 for v in porm.values() if "suena" in v), "de", len(porm))
    print("músicas de las que suenan todos sus temas:", sum(1 for v in porm.values() if all(e == "suena" for e in v)))
    print("con sistema (fallan esperable):", collections.Counter(x["estado"] for x in todo if x.get("sistema")))
