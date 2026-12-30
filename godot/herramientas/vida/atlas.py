"""Junta las fotos de cada persona (cuerpo, cabeza y extras) en un atlas: python herramientas/vida/atlas.py recursos/vida"""
import glob, os, re, shutil, sys
from PIL import Image
d = sys.argv[1]; A = Image.new('RGBA', (2048, 4096), (90, 80, 70, 255))
for f in sorted(glob.glob(d + '/tmp/*.webp')):
    n, t = map(int, re.findall(r'(\d+)_(\d)\.webp', f)[0]); x, w = ((0, 512), (512, 320), (832, 192))[t]; A.paste(Image.open(f).convert('RGBA').resize((w, 512), Image.LANCZOS), (n % 2 * 1024 + x, n // 2 * 512))
A.save(d + '/gente.webp', quality=88, exact=True); shutil.rmtree(d + '/tmp'); print(os.path.getsize(d + '/gente.webp') / 1e6, 'MB')
