import ctypes, sys, pathlib
sys.path.insert(0, "/home/claude/test"); import ym_prueba as Y
L = Y.L; L.ymMusicGetRegister.restype = ctypes.c_int; L.ymMusicGetRegister.argtypes = [ctypes.c_void_p, ctypes.c_int]
def notas(path, frames):
    d = pathlib.Path(path).read_bytes(); m = L.ymMusicCreateWithRate(44100); b = ctypes.create_string_buffer(d, len(d))
    L.ymMusicLoadMemory(m, b, len(d)); L.ymMusicSetLoopMode(m, 0); L.ymMusicPlay(m); blk = (ctypes.c_short * 882)(); out = []
    for _ in range(frames):
        L.ymMusicCompute(m, blk, 882)
        r = [L.ymMusicGetRegister(m, i) for i in range(11)]
        out.append(tuple((r[2*c] | (r[2*c+1] & 15) << 8) if (r[8+c] & 31) else 0 for c in range(3)))
    L.ymMusicDestroy(m); return out
def parecido(a, b):
    mejor = (0, 0)
    for off in range(-100, 101):
        pares = [(a[i], b[i + off]) for i in range(len(a)) if 0 <= i + off < len(b)]
        if not pares: continue
        s = sum(1 for x, y in pares if x == y) / len(pares)
        mejor = max(mejor, (s, off))
    return mejor
if __name__ == "__main__":
    a, b = notas(sys.argv[1], 1500), notas(sys.argv[2], 1500)
    s, off = parecido(a, b); print(f"coincidencia de notas: {s:.0%} (desfase {off} fotogramas)")
