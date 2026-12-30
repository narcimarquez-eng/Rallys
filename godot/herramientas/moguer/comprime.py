"""Último paso, tras a_mallas.gd: las mallas pasan de gzip a zstd al máximo (un 20 % menos). pip install zstandard
Cada .bin: 8 bytes con el tamaño en claro y luego los datos. python3 herramientas/moguer/comprime.py"""
import gzip, os, zstandard
from multiprocessing import Pool
D = os.path.dirname(os.path.abspath(__file__)) + '/../../recursos/tramos/moguer/'
def uno(n):
    z = open(D + n + '.bin', 'rb').read()
    if z[:2] != b'\x1f\x8b': return n, 'ya estaba'
    d = gzip.decompress(z); c = zstandard.ZstdCompressor(compression_params=zstandard.ZstdCompressionParameters.from_level(19, window_log=27)).compress(d)
    open(D + n + '.bin', 'wb').write(len(d).to_bytes(8, 'little') + c); return n, len(z), len(c) + 8
if __name__ == '__main__':
    with Pool(3) as p: print(*p.map(uno, ['casas', 'detalle', 'calle']), sep='\n')
