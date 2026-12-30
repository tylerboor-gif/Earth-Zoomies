#!/usr/bin/env python3
"""Makes Resources/Sounds/*.wav from sine waves and noise; nothing is recorded. Needs numpy."""
import wave
from pathlib import Path

import numpy as np

RATE = 32000
rng = np.random.default_rng(7)
OUT = Path(__file__).resolve().parents[1] / "Resources" / "Sounds"
A4 = 440.0


def note(semitones):
    return A4 * 2 ** (semitones / 12)


def t(seconds):
    return np.arange(int(RATE * seconds)) / RATE


def noise(seconds, low, high, slope=0.0):
    n = int(RATE * seconds)
    f = np.fft.rfftfreq(n, 1 / RATE)
    size = np.where((f > low) & (f < high), np.maximum(f, 1) ** slope, 0)
    x = np.fft.irfft(size * np.exp(2j * np.pi * rng.random(len(f))), n)
    return x / np.abs(x).max()


def bell(pitch, seconds, rate=3.0, bright=1.0):
    """A struck bar: a few tones that aren't quite in tune with each other, the high ones gone first."""
    x = t(seconds)
    out = np.zeros_like(x)
    for times, level, fall in ((1, 1, 1), (2.0, .45, 1.4), (3.01, .3 * bright, 2.2), (5.4, .16 * bright, 3.5), (8.9, .07 * bright, 5)):
        if pitch * times < RATE * .45:
            out += level * np.sin(2 * np.pi * pitch * times * x) * np.exp(-x * rate * fall)
    return out * np.minimum(x / .002, 1)


def horn(pitches, seconds, bright=6):
    """Brass: a stack of harmonics that opens and closes. `pitches` is one pitch for each moment."""
    x = t(seconds)
    turn = 2 * np.pi * np.cumsum(pitches * (1 + .006 * np.sin(2 * np.pi * 5.5 * x))) / RATE
    swell = np.minimum(x / .05, 1) * np.minimum((seconds - x) / .12, 1)
    return sum(np.sin(turn * k) / k ** 1.1 * swell ** (1 + k / bright) for k in range(1, 12)) * swell


def lay(*parts):
    """Parts of (start in seconds, level, sound) on top of each other."""
    out = np.zeros(max(int(RATE * at) + len(x) for at, _, x in parts))
    for at, level, x in parts:
        start = int(RATE * at)
        out[start:start + len(x)] += level * x
    return out


def sweep(low, high, seconds):
    x = t(seconds)
    return np.sin(2 * np.pi * np.cumsum(low * (high / low) ** (x / seconds)) / RATE)


def room(x, seconds=1.2, level=.25):
    """A tail of echoes."""
    tail = noise(seconds, 150, 7000, -.4) * np.exp(-t(seconds) * 5 / seconds)
    n = len(x) + len(tail)
    wet = np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(tail, n), n)
    out = np.zeros(n)
    out[:len(x)] = x / np.abs(x).max()
    return out + wet / np.abs(wet).max() * level


def save(name, x, level=.8):
    x = x / np.abs(x).max() * level
    tail = min(len(x), 1600)
    x[-tail:] *= np.linspace(1, 0, tail)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((x * 32767).astype("<i2").tobytes())


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    # Hermes: a quick run up a harp.
    save("Call", room(lay(*((i * .07, .6 + .05 * i, bell(note(n), 1.1, 4, .4)) for i, n in enumerate((-5, -1, 2, 4, 7, 11, 14))))), .6)
    save("Ring", room(lay((0, 1, bell(note(7), 1.0, 4)), (.06, .8, bell(note(11), 1.0, 4)), (0, .35, noise(.5, 800, 6000) * np.exp(-t(.5) * 9)))), .65)
    # The throw: air rushing past, up and away.
    rush = noise(1.6, 120, 5000, -.5) * np.minimum(t(1.6) / .5, 1) * np.exp(-np.maximum(t(1.6) - .5, 0) * 3.5)
    save("Throw", lay((0, 1, rush), (0, .4, sweep(180, 1400, .8) * np.minimum(t(.8) / .1, 1) * np.linspace(1, 0, len(t(.8))) ** 1.5), (.45, .9, bell(note(-5), 1.1, 3))))
    # A bowl catches fire, with one clear note.
    whoof = noise(.8, 60, 2500, -.6) * np.minimum(t(.8) / .06, 1) * np.exp(-t(.8) * 5)
    save("Light", room(lay((0, .9, whoof), (.05, .9, bell(note(3), 1.4, 2.6)), (.05, .4, bell(note(10), 1.4, 3)))), .75)
    # A sad trombone: three steps down and a long slide.
    steps = []
    for i, n in enumerate((-9, -10, -11)):
        steps.append((i * .26, 1, horn(np.full(int(RATE * .25), note(n)), .25)))
    x = t(.95)
    steps.append((.78, 1, horn(note(-12) * 2 ** (-(x / .95) ** 2 * 2 / 12), .95)))
    save("Wrong", room(lay(*steps), .8, .15), .7)
    save("Locked", room(lay((0, 1, bell(170, .7, 7, 2)), (.09, .6, bell(145, .7, 8, 2)), (0, .5, noise(.12, 300, 5000) * np.exp(-t(.12) * 40))), .5), .7)
    # The lock gives way: a chord that climbs, over grinding bronze.
    grind = noise(1.2, 70, 900, -.3) * (.6 + .4 * np.sign(np.sin(2 * np.pi * 13 * t(1.2)))) * np.exp(-t(1.2) * 2)
    save("Open", room(lay((0, .5, grind), *((.15 + i * .11, .8, bell(note(n), 1.8, 2)) for i, n in enumerate((-9, -5, -2, 3, 7))))), .75)
    # The flame is his: a brass chord swelling over fire.
    x = t(1.7)
    chord = sum(horn(np.full(len(x), note(n)), 1.7) for n in (-21, -9, -5, -2, 3))
    save("Take", room(lay((0, 1.0, chord / np.abs(chord).max()), (0, .7, noise(1.7, 50, 1800, -.7) * np.exp(-x * 1.5)), (.02, .35, bell(note(15), 1.6, 2.4)))), .85)
    # Thunder close by: a crack, then rolling away.
    roll = noise(3.0, 25, 420, -.9) * (np.exp(-t(3.0) * 1.3) * (.65 + .35 * np.interp(t(3.0), np.linspace(0, 3, 13), rng.random(13))))
    save("Thunder", lay((0, 1, noise(.28, 200, 12000, -.2) * np.exp(-t(.28) * 16)), (.03, 1.0, roll), (.1, .5, noise(.4, 80, 3000, -.5) * np.exp(-t(.4) * 8))), .9)
    # The thunder start: a thump in the chest and air tearing.
    x = t(.9)
    thump = np.sin(2 * np.pi * np.cumsum(38 + 110 * np.exp(-x * 14)) / RATE) * np.exp(-x * 5)
    save("Kick", lay((0, 1, thump), (0, .8, noise(.2, 300, 9000) * np.exp(-t(.2) * 22)), (.02, .6, noise(.9, 150, 3500, -.4) * np.minimum(x / .04, 1) * np.exp(-x * 4))), .9)
    for file in sorted(OUT.glob("*.wav")):
        print(f"{file.stem:8} {file.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
