"""The TUMFTM road survey: read a circuit, lay it onto a race's own frame, and match it to the racing line lap-wise.

The survey is a centre line with the road's width to each side, in metres, in a frame of its own. A similarity transform
(turn, shift, one scale) puts it on the frame of the race. Source and licence: data/external/tum-racetracks/.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
from replay.source import ROOT
from replay.track import Line, closed_resample, project
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.optimize import least_squares

SURVEY = ROOT / "data" / "external" / "tum-racetracks"
CAR_HALF = 1.0  # metres: a car's middle stays at least this far inside the road edge
# replay location (after LOCATION_ALIAS) -> survey file. Circuits not here have no survey.
FILES = {
    "Austin": "Austin", "Barcelona": "Catalunya", "Budapest": "Budapest", "Melbourne": "Melbourne", "Mexico City": "MexicoCity",
    "Montréal": "Montreal", "Monza": "Monza", "Nürburgring": "Nuerburgring", "Sakhir": "Sakhir", "Shanghai": "Shanghai",
    "Silverstone": "Silverstone", "Sochi": "Sochi", "Spa-Francorchamps": "Spa", "Spielberg": "Spielberg", "Suzuka": "Suzuka",
    "São Paulo": "SaoPaulo", "Yas Island": "YasMarina", "Zandvoort": "Zandvoort",
}


@dataclass
class Road:
    """A closed road about every metre: middle x, y and metres to the left and right edge."""

    line: Line  # p = (n, 3); the third column is unused here
    left: np.ndarray
    right: np.ndarray


def read(name: str, folder: Path = SURVEY) -> np.ndarray:
    """(n, 4): x, y, width right, width left."""
    return np.loadtxt(folder / "tracks" / f"{name}.csv", delimiter=",", comments="#")


def _even(p: np.ndarray, n: int) -> tuple[np.ndarray, float]:
    q = np.vstack([p, p[:1]])
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(q[:, :2], axis=0).T))]
    s = np.arange(n) * d[-1] / n
    return np.interp(s, d, q[:, 0]) + 1j * np.interp(s, d, q[:, 1]), float(d[-1])


def _similar(a: np.ndarray, b: np.ndarray, w: np.ndarray) -> tuple[complex, complex]:
    """k, m so that k * a + m is closest to b (complex points, weights w)."""
    ma, mb = np.average(a, weights=w), np.average(b, weights=w)
    k = np.sum(w * np.conj(a - ma) * (b - mb)) / np.sum(w * np.abs(a - ma) ** 2)
    return k, mb - k * ma


def register(csv: np.ndarray, line: Line) -> tuple[complex, complex, int]:
    """The transform (k, m) that lays the survey on the race's line, and the survey point nearest the race's start.

    First a rough fit by shape at every possible starting point, then nearest points with misfits given little say (a layout
    changed since the survey must not pull the rest), then the edges themselves: the line should be on the road.
    """
    n = 1024
    a, _ = _even(line.p, n)
    z, _ = _even(csv, 8 * n)
    y = z[::8]
    A, Y = a - a.mean(), y - y.mean()
    shift = int(np.argmax(np.abs(np.fft.ifft(np.fft.fft(A) * np.conj(np.fft.fft(Y))))))
    k, m = _similar(np.roll(y, shift), a, np.ones(n))
    for it in range(80):
        d = np.abs(a[:, None] - (k * z + m)[None])
        i = np.argmin(d, 1)
        e = d[np.arange(n), i]
        w = 1 / (1 + (e / max(3.0, 20 - it)) ** 2) ** 2
        k, m = _similar(z[i], a, w)
    q = np.vstack([csv, csv[:1]])
    cum = np.r_[0, np.cumsum(np.hypot(*np.diff(q[:, :2], axis=0).T))]
    s = np.arange(len(z)) * cum[-1] / len(z)
    wr, wl = np.interp(s, cum, q[:, 2]), np.interp(s, cum, q[:, 3])
    tan = np.roll(z, -4) - np.roll(z, 4)
    tan /= np.abs(tan)
    mid = z.mean()

    def fine(p, i):
        kk = k * np.exp(p[0] / 1e3 + 1j * p[1] / 1e3)
        zz = kk * (z[i] - mid) + k * mid + m + p[2] + 1j * p[3]
        t = tan[i] * kk / abs(kk)
        lat = ((a - zz) * np.conj(t)).imag
        return kk, k * mid + m + p[2] + 1j * p[3] - kk * mid, lat, np.maximum(lat - wl[i], -lat - wr[i])

    p = np.zeros(4)
    for _ in range(6):
        kk, mm, _, _ = fine(p, i)
        i = np.argmin(np.abs(a[:, None] - (kk * z + mm)[None]), 1)

        def res(p, i=i):
            _, _, lat, out = fine(p, i)
            return np.r_[np.maximum(0, out + CAR_HALF), 0.15 * lat]

        p = least_squares(res, p, loss="soft_l1", f_scale=1.0).x
    kk, mm, _, _ = fine(p, i)
    return kk, mm, int(np.argmin(np.abs(csv[:, 0] + 1j * csv[:, 1] - (line.p[0, 0] + 1j * line.p[0, 1] - mm) / kk)))


def place(csv: np.ndarray, line: Line) -> tuple[Road, float]:
    """The survey in the race's frame, starting near the race's start line. Also returns the scale used."""
    k, m, i0 = register(csv, line)
    c = np.roll(csv, -i0, axis=0)
    z = k * (c[:, 0] + 1j * c[:, 1]) + m
    q = closed_resample(np.c_[z.real, z.imag, c[:, 2] * abs(k), c[:, 3] * abs(k)])
    return Road(Line(np.c_[q.p[:, :2], np.zeros(q.n)], q.length), q.p[:, 3], q.p[:, 2]), abs(k)


def match(line: Line, road: Line) -> tuple[np.ndarray, np.ndarray]:
    """For each point of the racing line, s along the road (unwrapped, rising) and metres left of its middle.

    Followed along the lap, never by nearest point alone: Suzuka crosses itself and some straights run side by side.
    """
    u = np.arange(line.n) * line.step
    sp = u / line.length * road.length
    x, y = line.p[:, 0], line.p[:, 1]
    r = np.zeros(line.n)
    for half in (150.0, 60.0, 30.0):
        s, d = project(road, x, y, sp + r, half=half)
        r = median_filter(s - sp, 61, mode="wrap")
    s = np.maximum.accumulate(s)
    return gaussian_filter1d(s - sp, 1.0, mode="wrap") + sp, d
