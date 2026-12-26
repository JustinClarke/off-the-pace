"""Centreline geometry: build it from clean laps, project cars onto it, find the start line, corners, pit lane, DRS zones."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d


@dataclass
class Line:
    """Closed centreline sampled about every metre. s runs 0..length."""

    p: np.ndarray  # (n, 3)
    length: float

    @property
    def n(self) -> int:
        return len(self.p)

    @property
    def step(self) -> float:
        return self.length / self.n

    def tangents(self) -> np.ndarray:
        d = np.roll(self.p[:, :2], -1, 0) - np.roll(self.p[:, :2], 1, 0)
        return d / np.maximum(np.hypot(d[:, 0], d[:, 1])[:, None], 1e-9)

    def at(self, s) -> np.ndarray:
        """Points at s metres (any real, wraps)."""
        f = np.mod(np.asarray(s, float), self.length) / self.step
        i = np.floor(f).astype(int) % self.n
        w = (f - np.floor(f))[..., None]
        return self.p[i] * (1 - w) + self.p[(i + 1) % self.n] * w

    def normal_at(self, s) -> np.ndarray:
        t = self.tangents()
        f = np.mod(np.asarray(s, float), self.length) / self.step
        i = np.floor(f).astype(int) % self.n
        w = (f - np.floor(f))[..., None]
        v = t[i] * (1 - w) + t[(i + 1) % self.n] * w
        return np.stack([-v[..., 1], v[..., 0]], -1)


def closed_resample(p: np.ndarray, step: float = 1.0) -> Line:
    """Resample a closed polyline evenly by its horizontal length, through a periodic cubic spline."""
    q = np.vstack([p, p[:1]])
    seg = np.hypot(*np.diff(q[:, :2], axis=0).T)
    keep = np.r_[True, seg > 1e-6]
    q = q[keep]
    q[-1] = q[0]
    for _ in range(2):  # second pass makes the spacing even along the spline itself
        cum = np.r_[0, np.cumsum(np.hypot(*np.diff(q[:, :2], axis=0).T))]
        cs = CubicSpline(cum, q, bc_type="periodic")
        n = max(16, int(round(cum[-1] / step)))
        q = cs(np.linspace(0, cum[-1], n + 1))
        q[-1] = q[0]
    length = float(np.hypot(*np.diff(q[:, :2], axis=0).T).sum())
    return Line(q[:-1], length)


def project(line: Line, x, y, s_pred, half: float = 150.0) -> tuple[np.ndarray, np.ndarray]:
    """Nearest point on the line within +-half metres of the predicted s.

    Returns (s, d): s is unwrapped next to s_pred (so it can exceed the length or be negative), d is the signed offset,
    positive to the left. The window is what stops a car jumping to a parallel straight.
    """
    x, y, s_pred = (np.asarray(v, float) for v in (x, y, s_pred))
    k = int(np.ceil(half / line.step))
    k = min(k, line.n // 2 - 1)
    coarse = max(1, int(round(4 / line.step)))
    tan = line.tangents()
    s_out = np.empty(len(x))
    d_out = np.empty(len(x))
    for a in range(0, len(x), 4000):
        sl = slice(a, a + 4000)
        c = np.floor(s_pred[sl] / line.step).astype(int)
        off = np.arange(-k, k + 1, coarse)
        idx = (c[:, None] + off[None]) % line.n
        dist = (line.p[idx, 0] - x[sl, None]) ** 2 + (line.p[idx, 1] - y[sl, None]) ** 2
        b = c + off[np.argmin(dist, 1)]
        fine = np.arange(-coarse, coarse + 1)
        idx = (b[:, None] + fine[None]) % line.n
        dist = (line.p[idx, 0] - x[sl, None]) ** 2 + (line.p[idx, 1] - y[sl, None]) ** 2
        b = b + fine[np.argmin(dist, 1)]
        m = b % line.n
        dx, dy = x[sl] - line.p[m, 0], y[sl] - line.p[m, 1]
        along = np.clip(dx * tan[m, 0] + dy * tan[m, 1], -line.step, line.step)
        s_out[sl] = b * line.step + along
        d_out[sl] = -dx * tan[m, 1] + dy * tan[m, 0]
    return s_out, d_out


def without_overlap(p: np.ndarray, reach: float = 60.0) -> np.ndarray:
    """A lap cut a moment late runs past its own first point. Joining it up would fold the line there, so the extra end is cut off."""
    d = p[min(3, len(p) - 1), :2] - p[0, :2]
    d = d / max(np.hypot(*d), 1e-9)
    rel = p[:, :2] - p[0, :2]
    past = (rel @ d >= -1.0) & (np.hypot(*rel.T) < reach)
    end = len(p)
    while end > len(p) // 2 and past[end - 1]:
        end -= 1
    return p[:end]


def build_line(laps: list[np.ndarray], passes: int = 4) -> Line:
    """Median racing line of several laps. Each lap is an (n, 3) array of x, y, z in metres, in driving order, one whole lap."""
    seed = without_overlap(max(laps, key=len))
    line = closed_resample(seed)
    fr = []
    for p in laps:
        cum = np.r_[0, np.cumsum(np.hypot(*np.diff(p[:, :2], axis=0).T))]
        total = cum[-1] + np.hypot(*(p[0, :2] - p[-1, :2]))
        fr.append(cum / total)
    # align every lap's start with the seed's
    pts = np.vstack(laps)
    for it in range(passes):
        s_all = []
        for p, f in zip(laps, fr):
            s0, _ = project(line, p[:1, 0], p[:1, 1], [0.0], half=min(400.0, line.length / 3))
            s, _ = project(line, p[:, 0], p[:, 1], s0[0] + f * line.length, half=250 if it == 0 else 150)
            s_all.append(s)
        s = np.mod(np.concatenate(s_all), line.length)
        nrm = line.normal_at(s)
        c = line.at(s)
        d = (pts[:, 0] - c[:, 0]) * nrm[:, 0] + (pts[:, 1] - c[:, 1]) * nrm[:, 1]
        dz = pts[:, 2] - c[:, 2]
        o = np.argsort(s)
        s, d, dz = s[o], d[o], dz[o]
        m = int(round(line.length / 4))
        g = np.arange(m) * line.length / m
        w = 7.0 if it < 2 else 5.0
        ss = np.r_[s - line.length, s, s + line.length]
        dd, zz = np.tile(d, 3), np.tile(dz, 3)
        lo, hi = np.searchsorted(ss, g - w), np.searchsorted(ss, g + w)
        med = np.array([np.median(dd[a:b]) if b - a >= 3 else np.nan for a, b in zip(lo, hi)])
        mz = np.array([np.median(zz[a:b]) if b - a >= 3 else np.nan for a, b in zip(lo, hi)])
        for v in (med, mz):
            bad = np.isnan(v)
            if bad.any():
                v[bad] = np.interp(g[bad], g[~bad], v[~bad], period=line.length)
        med = gaussian_filter1d(med, 1.5, mode="wrap")
        mz = gaussian_filter1d(mz, 4, mode="wrap")
        base = line.at(g)
        nn = line.normal_at(g)
        q = base.copy()
        q[:, :2] += nn * med[:, None]
        q[:, 2] += mz
        line = closed_resample(q)
    # light smoothing (sigma 4 m) removes sampling noise; at a 10 m hairpin radius this moves the line by under 1 m
    q = gaussian_filter1d(line.p, 4 / line.step, axis=0, mode="wrap")
    return closed_resample(q)


def roll_line(line: Line, s0: float) -> Line:
    """Same line, starting at s0."""
    return Line(line.at(s0 + np.arange(line.n) * line.step), line.length)
