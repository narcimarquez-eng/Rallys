import struct, zlib, array

class MDT02:
    """Lector del MDT02 (GeoTIFF float32 en tiles, deflate + predictor 3)."""
    def __init__(self, ruta):
        self.f = open(ruta, 'rb')
        d = self.f.read(8)
        self.bo = '<' if d[:2] == b'II' else '>'
        off = struct.unpack(self.bo + 'I', d[4:8])[0]
        self.f.seek(off)
        n = struct.unpack(self.bo + 'H', self.f.read(2))[0]
        t = {}
        for _ in range(n):
            tag, typ, cnt, val = struct.unpack(self.bo + 'HHII', self.f.read(12))
            t[tag] = (typ, cnt, val)
        self.tags = t
        self.w = t[256][2]; self.h = t[257][2]
        self.tw = t[322][2]; self.th = t[323][2]
        self.pred = t.get(317, (0, 0, 1))[2]
        ps = self._vals(33550); tp = self._vals(33922)
        self.paso = ps[0]
        self.x0 = tp[3]; self.y0 = tp[4]          # esquina noroeste
        self.off = self._vals(324); self.cnt = self._vals(325)
        self.ntx = (self.w + self.tw - 1) // self.tw
        self.cache = {}

    def _vals(self, tag):
        typ, cnt, val = self.tags[tag]
        sz = {1: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8}[typ]
        if cnt * sz <= 4:
            return [val]
        self.f.seek(val)
        raw = self.f.read(cnt * sz)
        fmt = {3: 'H', 4: 'I', 11: 'f', 12: 'd'}[typ]
        return list(struct.unpack(self.bo + str(cnt) + fmt, raw))

    def _tile(self, ti, tj):
        k = (ti, tj)
        if k in self.cache:
            return self.cache[k]
        i = tj * self.ntx + ti
        self.f.seek(self.off[i])
        raw = bytearray(zlib.decompress(self.f.read(self.cnt[i])))
        W = self.tw
        if self.pred == 3:                      # diferencias en coma flotante
            fila = W * 4
            for r in range(self.th):
                b = r * fila
                for q in range(b + 1, b + fila):
                    raw[q] = (raw[q] + raw[q - 1]) & 0xFF
                orden = bytearray(fila)
                for p in range(W):
                    for c in range(4):
                        orden[p * 4 + c] = raw[b + c * W + p]
                raw[b:b + fila] = orden
        a = array.array('f')
        a.frombytes(bytes(raw))
        if (self.bo == '<') != (struct.pack('=I', 1) == struct.pack('<I', 1)):
            a.byteswap()
        if self.pred == 3 and self.bo == '<':
            a.byteswap()                        # el predictor guarda el byte alto primero
        if len(self.cache) > 24:
            self.cache.clear()
        self.cache[k] = a
        return a

    def pixel(self, col, fil):
        col = max(0, min(self.w - 1, col)); fil = max(0, min(self.h - 1, fil))
        ti, tj = col // self.tw, fil // self.th
        a = self._tile(ti, tj)
        return a[(fil - tj * self.th) * self.tw + (col - ti * self.tw)]

    def cota(self, E, N):
        c = (E - self.x0) / self.paso - 0.5
        r = (self.y0 - N) / self.paso - 0.5
        c0, r0 = int(c // 1), int(r // 1)
        tc, tr = c - c0, r - r0
        z00 = self.pixel(c0, r0); z10 = self.pixel(c0 + 1, r0)
        z01 = self.pixel(c0, r0 + 1); z11 = self.pixel(c0 + 1, r0 + 1)
        return (z00 * (1 - tc) + z10 * tc) * (1 - tr) + (z01 * (1 - tc) + z11 * tc) * tr
