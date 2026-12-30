#!/usr/bin/env python3
"""Sintetiza los sonidos del juego (bucles sin corte) en ../recursos/sonido."""
import numpy as np, wave, os
R = 32000; sal = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'recursos', 'sonido'); rng = np.random.default_rng(3)
def guarda(n, x, pico=.85):
    x = x / np.abs(x).max() * pico; w = wave.open(f'{sal}/{n}.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(R); w.writeframes((x * 32767).astype('<i2').tobytes()); w.close()
def banda(seg, f0, f1, pend=0.):  # ruido periódico: se filtra en frecuencia, así el bucle no se nota
    n = int(R * seg); f = np.fft.rfftfreq(n, 1 / R); m = 1 / (1 + (f0 / np.maximum(f, 1)) ** 4) / (1 + (f / f1) ** 4) * np.maximum(f, 20) ** pend
    return np.fft.irfft(m * np.exp(2j * np.pi * rng.random(len(f))), n)
# motor a 3000 rpm: 25 vueltas/s, 100 explosiones/s, con cilindros desiguales y el retumbar del escape
n = R * 2; t = np.arange(n) / R; x = np.zeros(n)
for k in range(1, 120):
    f = 12.5 * k; orden = f / 25
    a = (1.0 if k % 8 == 0 else .34 if k % 4 == 0 else .13 if k % 2 == 0 else .05) / (1 + (f / 420) ** 1.25)
    a *= 1 + 1.4 * np.exp(-((f - 230) / 90) ** 2) + .8 * np.exp(-((f - 640) / 160) ** 2); x += a * np.sin(2 * np.pi * f * t + rng.random() * 6.283)
exp_ = (.5 + .5 * np.cos(2 * np.pi * 100 * t)) ** 3
x = np.tanh(x / np.abs(x).max() * 2.6) + .16 * banda(2, 300, 3500) / .02 * .02 / np.abs(banda(2, 300, 3500)).max() * exp_
guarda('motor', x)
g = banda(2, 250, 3800, -.2); g /= g.std(); chinas = np.zeros(R * 2)
for p in rng.integers(0, R * 2, 420):
    l = 180; c = np.exp(-np.arange(l) / 28) * np.sin(2 * np.pi * rng.uniform(900, 3600) * np.arange(l) / R) * rng.uniform(.5, 3.5); chinas[(p + np.arange(l)) % (R * 2)] += c
guarda('grava', g * .7 + chinas); guarda('derrape', banda(2, 500, 2600, -.3) * (1 + .35 * np.sin(2 * np.pi * 9 * np.arange(R * 2) / R))); guarda('viento', banda(3, 120, 900, -.6))
t = np.arange(int(R * .5)) / R; guarda('golpe', np.exp(-t * 14) * np.sin(2 * np.pi * (70 * t + 6 * np.exp(-t * 20))) + .5 * np.exp(-t * 30) * rng.normal(size=len(t)))
for nom, f, d in (('pitido', 620, .18), ('salida', 1240, .55), ('control', 990, .16)):
    t = np.arange(int(R * d)) / R; e = np.minimum(1, t * 200) * np.minimum(1, (d - t) * 60); guarda(nom, e * (np.sin(2 * np.pi * f * t) + .3 * np.sin(4 * np.pi * f * t)), .5)
t = np.arange(int(R * .35)) / R; guarda('valvula', np.exp(-t * 13) * rng.normal(size=len(t)) * np.minimum(1, t * 300), .5)
rc = np.random.default_rng(8); t = np.arange(int(R * .7)) / R  # chapa: modos de placa que se apagan, con el golpe seco y un rebote
g = sum(a * np.exp(-t * d) * np.sin(2 * np.pi * f * t + rc.random() * 6.28) for f, a, d in ((212, 1, 11), (388, .8, 13), (571, .7, 15), (934, .55, 18), (1420, .4, 22), (2130, .3, 27), (3290, .2, 34))) + .7 * np.exp(-t * 70) * rc.normal(size=len(t))
r = int(R * .16); g[r:] += .35 * g[:-r]; guarda('chapa', np.tanh(g * .9) * np.minimum(1, (t[-1] - t) * 40), .7)
# lluvia: siseo con gotas sueltas
g = banda(3, 900, 9000, -.25); g /= g.std(); r2 = np.random.default_rng(12); gotas = np.zeros(R * 3)
for p in r2.integers(0, R * 3, 900):
    l = 140; c = np.exp(-np.arange(l) / 22) * np.sin(2 * np.pi * r2.uniform(1800, 6000) * np.arange(l) / R) * r2.uniform(.5, 3); gotas[(p + np.arange(l)) % (R * 3)] += c
guarda('lluvia', g * .8 + gotas, .6)
# público: palmas sueltas, un murmullo de voces («eeeh», por formantes) y algún silbido
n = R * 6; x = np.zeros(n); r2 = np.random.default_rng(21)
def pon(c, p, g=1.): x[(p + np.arange(len(c))) % n] += c * g
for quien in range(26):
    ritmo = r2.uniform(.17, .29); t0 = r2.uniform(0, .3); fuerza = r2.uniform(.25, 1); f = r2.uniform(900, 1900)
    for k in range(int(6 / ritmo)):
        l = 900; c = r2.normal(size=l) * np.exp(-np.arange(l) / r2.uniform(60, 130)); c = np.convolve(c, np.sin(2 * np.pi * f * np.arange(40) / R) * np.hanning(40), 'same'); pon(c / np.abs(c).max(), int((t0 + k * ritmo + r2.normal() * .012) * R) % n, fuerza * .34)
for quien in range(30):
    l = int(R * r2.uniform(.7, 1.9)); t = np.arange(l) / R; f0 = r2.choice([r2.uniform(130, 210), r2.uniform(230, 380)]); f = f0 * (1 + .22 * np.sin(np.pi * np.minimum(1, t / t[-1] * 1.3)) + .012 * np.sin(2 * np.pi * r2.uniform(4, 7) * t)); fase = 2 * np.pi * np.cumsum(f) / R; c = np.zeros(l)
    for k in range(1, 18):
        h = f0 * k; c += np.sin(k * fase + r2.random() * 6) * (np.exp(-((h - 560) / 190) ** 2) + .75 * np.exp(-((h - 1750) / 300) ** 2) + .4 * np.exp(-((h - 2600) / 400) ** 2) + .04)
    pon(c / np.abs(c).max() * np.abs(np.sin(np.pi * t / t[-1])) ** .6, r2.integers(0, n), r2.uniform(.12, .34))
for quien in range(3):
    l = int(R * .7); t = np.arange(l) / R; f = 2100 + 900 * np.sin(np.pi * t / .7) ** 2; pon(np.sin(2 * np.pi * np.cumsum(f) / R) * np.sin(np.pi * t / .7), r2.integers(0, n), .13)
guarda('publico', np.tanh(x * .9), .8)
t = np.arange(int(R * 1.1)) / R; e = np.minimum(1, t * 40) * np.minimum(1, (1.1 - t) * 14)  # bocina de aire
guarda('bocina', np.tanh(sum(np.sign(np.sin(2 * np.pi * f * t)) * a + np.sin(2 * np.pi * f * 2 * t) * .3 for f, a in ((371, .6), (467, .5))) + .1 * r2.normal(size=len(t))) * e, .5)
