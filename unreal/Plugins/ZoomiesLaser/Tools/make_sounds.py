#!/usr/bin/env python3
"""Makes Resources/Sounds/*.wav from noise and sine waves; nothing is recorded. Needs numpy."""
import wave
from pathlib import Path

import numpy as np

RATE = 32000
rng = np.random.default_rng(29)
OUT = Path(__file__).resolve().parents[1] / "Resources" / "Sounds"


def t(seconds):
    return np.arange(int(RATE * seconds)) / RATE


def noise(seconds, low, high, slope=0.0):
    """Noise between two pitches, seamless when looped. Slope below 0 makes it darker."""
    n = int(RATE * seconds)
    f = np.fft.rfftfreq(n, 1 / RATE)
    size = np.where((f > low) & (f < high), np.maximum(f, 1) ** slope, 0)
    x = np.fft.irfft(size * np.exp(2j * np.pi * rng.random(len(f))), n)
    return x / np.abs(x).max()


def fade(seconds, rate, attack=0.003):
    x = t(seconds)
    return np.minimum(x / attack, 1) * np.exp(-x * rate)


def bits(seconds, count, low, high, rate, until):
    """Many short knocks, thinning out: rubble, or glass when high."""
    out = np.zeros(int(RATE * seconds))
    for _ in range(count):
        at = int(RATE * until * rng.random() ** 2)
        length = min(len(out) - at, int(RATE * 0.25))
        if length <= 0:
            continue
        x = np.arange(length) / RATE
        out[at:at + length] += np.sin(2 * np.pi * rng.uniform(low, high) * x) * np.exp(-x * rate * rng.uniform(0.6, 1.6)) * rng.uniform(0.2, 1)
    return out / np.abs(out).max()


def save(name, x, level=0.85):
    x = x / np.abs(x).max() * level
    if name not in ("Hum", "Sizzle"):
        tail = min(len(x), 800)
        x[-tail:] *= np.linspace(1, 0, tail)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((x * 32767).astype("<i2").tobytes())


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    # Whole numbers of waves in two seconds, so the loops have no seam.
    x = t(2)
    hum = sum(np.sin(2 * np.pi * f * x + p) * a for f, a, p in ((55, 1, 0), (110.5, .7, 1), (165, .35, 2), (221, .3, .5), (882, .12, 0), (1323.5, .06, 1)))
    save("Hum", hum * (1 + .25 * np.sin(2 * np.pi * 13 * x)) + noise(2, 2000, 7000) * .25, .6)
    save("Sizzle", noise(2, 1800, 12000, -.3) * (.6 + .4 * noise(2, 3, 40)) + noise(2, 80, 300) * .3, .6)
    x = t(.45)
    save("On", np.sin(2 * np.pi * (140 * x + 1500 * x ** 2)) * fade(.45, 5, .05) + noise(.45, 1500, 9000) * fade(.45, 9, .1) * .4, .7)
    save("Off", np.sin(2 * np.pi * (900 * x - 850 * x ** 2)) * fade(.45, 8), .6)
    save("Break", noise(1.3, 40, 2500, -.6) * fade(1.3, 9) + bits(1.3, 60, 120, 900, 45, .9) * .7)
    save("Collapse", noise(4, 25, 900, -.8) * np.sin(np.pi * np.minimum(t(4) / 4, 1) ** .5) + bits(4, 260, 60, 500, 30, 3.4) * .6 + noise(4, 30, 120) * fade(4, 1.2, .1) * .7)
    save("Glass", bits(1.2, 90, 2200, 9000, 28, .8) + noise(1.2, 3000, 14000) * fade(1.2, 22) * .7, .7)
    x = t(2.6)
    save("Blast", np.tanh(2.5 * (np.sin(2 * np.pi * (38 * x + 9 * (1 - np.exp(-x * 9)))) * fade(2.6, 3) + noise(2.6, 30, 3500, -.5) * fade(2.6, 4) + noise(2.6, 30, 200) * fade(2.6, 1.5) * .5)))
    save("Ignite", noise(.9, 120, 2600, -.4) * np.sin(np.pi * t(.9) / .9) ** 2, .7)
    x = t(2.2)
    creak = np.sin(2 * np.pi * np.cumsum(90 + 60 * x + 25 * noise(2.2, 1, 9)) / RATE)
    save("Creak", np.sign(creak) * np.abs(creak) ** 6 * np.sin(np.pi * x / 2.2) * (.5 + .5 * noise(2.2, 4, 30)) + bits(2.2, 14, 300, 1400, 60, 2.0) * .8, .7)
    save("Thump", noise(.6, 30, 400, -.5) * fade(.6, 13) + np.sin(2 * np.pi * 52 * t(.6)) * fade(.6, 14), .8)


if __name__ == "__main__":
    main()
