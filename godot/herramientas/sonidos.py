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
