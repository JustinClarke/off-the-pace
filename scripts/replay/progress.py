"""Where each car is, as laps completed plus a fraction, from three sources that check each other.

  timing line   exact times the car completed each lap (laps.Time)      -> anchors
  speed         integrated, gives the shape of the motion between them  -> prediction
  position      x, y samples projected onto the centreline near the prediction -> correction
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .source import Channel
from .track import Line, project

KMH = 1 / 3.6


def bad_position_mask(ch: Channel) -> np.ndarray:
    """True where the source sent a placeholder: (0, 0), or one frozen point while the car is moving.

    2018 and 2019 do this on the grid and in the pit lane.
    """
    n = len(ch.pt)
    if n == 0:
        return np.zeros(0, bool)
    zero = (np.abs(ch.x) < 0.05) & (np.abs(ch.y) < 0.05)
    bad = zero.copy()
    if len(ch.ct) > 2:
        same = np.r_[False, (np.diff(ch.x) == 0) & (np.diff(ch.y) == 0)]
        start = np.flatnonzero(~same)  # first sample of each run of identical points
        end = np.r_[start[1:], n]
        dist = speed_integral(ch)
        for a, b in zip(start, end):
            if b - a >= 4:
                moved = np.interp(ch.pt[b - 1], ch.ct, dist) - np.interp(ch.pt[a], ch.ct, dist)
                if moved > 25:
                    bad[a:b] = True
    return bad


def speed_integral(ch: Channel, max_gap: float = 2.0) -> np.ndarray:
    """Distance in metres at each car sample. Over gaps in the car data the position track fills in when it can."""
    v = ch.car["speed"] * KMH
    dt = np.diff(ch.ct)
    step = (v[1:] + v[:-1]) / 2 * dt
    for i in np.flatnonzero(dt > max_gap):
        a, b = ch.ct[i], ch.ct[i + 1]
        m = (ch.pt >= a) & (ch.pt <= b) & ~((ch.x == 0) & (ch.y == 0))
        if m.sum() > dt[i] * 1.5:
            step[i] = np.hypot(np.diff(ch.x[m]), np.diff(ch.y[m])).sum()
    return np.r_[0, np.cumsum(step)]


@dataclass
class Anchors:
    """Times at which the car completed lap k (k = 1, 2, ...)."""

    lap: np.ndarray
    t: np.ndarray


def predict(t: np.ndarray, dist: np.ndarray, anc: Anchors, dist_at: np.ndarray, lap_dist: float) -> np.ndarray:
    """Laps completed at time t from speed alone, exact at every anchor.

    dist = integrated distance at t, dist_at = integrated distance at the anchors, lap_dist = integrated distance of a normal
    lap. Before the first anchor and after the last one the normal lap distance sets the scale.
    """
    if len(anc.t) == 0:
        raise ValueError("no anchors")
    u = np.empty(len(t))
    i = np.searchsorted(anc.t, t, side="right")
    first, last = i == 0, i == len(anc.t)
    u[first] = anc.lap[0] - (dist_at[0] - dist[first]) / lap_dist
    u[last] = anc.lap[-1] + (dist[last] - dist_at[-1]) / lap_dist
    m = ~first & ~last
    a, b = i[m] - 1, i[m]
    span = dist_at[b] - dist_at[a]
    ok = span > 1.0
    f = np.where(ok, (dist[m] - dist_at[a]) / np.where(ok, span, 1), (t[m] - anc.t[a]) / np.maximum(anc.t[b] - anc.t[a], 1e-6))
    u[m] = anc.lap[a] + f * (anc.lap[b] - anc.lap[a])
    return u


def median_filter(v: np.ndarray, k: int) -> np.ndarray:
    if len(v) < 3:
        return v
    k = min(k, len(v) if len(v) % 2 else len(v) - 1)
    p = np.pad(v, k // 2, mode="edge")
    return np.median(np.lib.stride_tricks.sliding_window_view(p, k), axis=1)


@dataclass
class Fit:
    pt: np.ndarray  # times of good position samples
    u: np.ndarray  # progress of each (raw projection, before the timing-line correction)
    d: np.ndarray  # signed offset from the centreline, metres
    r: np.ndarray  # u - prediction


def fit_positions(line: Line, ch: Channel, good: np.ndarray, pred: np.ndarray) -> Fit:
    """Project the good samples next to the prediction, twice: a wide window, then a narrow one round the smoothed result."""
    x, y, pt = ch.x[good], ch.y[good], ch.pt[good]
    sp = pred * line.length
    s, _ = project(line, x, y, sp, half=min(250.0, line.length / 8))
    r = median_filter(s - sp, 15)
    s, d = project(line, x, y, sp + r, half=60.0)
    return Fit(pt, s / line.length, d, (s - sp) / line.length)
