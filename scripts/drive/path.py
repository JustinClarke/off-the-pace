"""The line the ghosts drive: the source's reference line, eased where no car could follow it.

Every car's position is put on one reference line by the source. In places that line bends more sharply than a car at the
recorded speed could (over 10 g in Suzuka's 130R), so it is moved by as little as makes the sideways force possible and
smooth, and kept inside the road edges.
"""

from __future__ import annotations

import numpy as np
from replay.track import Line, closed_resample
from scipy.ndimage import gaussian_filter1d
from scipy.sparse import diags, identity, vstack
from scipy.sparse.linalg import spsolve

from .road import Built, as_drawn, curvature, on_segments, _track

G = 9.81
EDGE = 1.15  # metres kept to the road edge
STAY = 2.0  # metres: how far moving off the reference line counts as one unit of cost
JOLT = 45.0  # m/s3: change of sideways force that counts as one unit
STEP = 2.0


def grip(v: np.ndarray) -> np.ndarray:
    """Sideways force a car can hold for a while, m/s2: more with speed, from downforce."""
    return G * np.minimum(5.2, 2.3 + 0.00065 * v**2)


def ease(line: Line, v: np.ndarray, left: np.ndarray, right: np.ndarray, rounds: int = 25) -> np.ndarray:
    """Metres to the left to move each point of the line. v, left and right (room to each edge) are per point of the line."""
    n = int(round(line.length / STEP))
    h = line.length / n
    at = np.arange(n) * h
    get = lambda a: np.interp(at, np.arange(line.n) * line.step, a, period=line.length)  # noqa: E731
    k0, v2 = get(curvature(line.p, line.step, 2.5)), get(gaussian_filter1d(v, 5, mode="wrap"))
    lo, hi = -(get(right) - EDGE), get(left) - EDGE
    mid = (lo + hi) / 2
    lo, hi = np.minimum(lo, mid), np.maximum(hi, mid)
    top = grip(v2)
    off = lambda d, j: diags([np.full(n - abs(j), d), np.full(abs(j), d)], [j, j - np.sign(j) * n], shape=(n, n))  # noqa: E731
    D2 = (off(1.0, 1) + off(1.0, -1) - 2 * identity(n)) / h**2 + diags(k0**2)
    D1 = (off(1.0, 1) - identity(n)) / h
    V = diags(v2**2)
    J, j0 = diags(v2) @ D1 @ V @ D2 / JOLT, v2 * (D1 @ (v2**2 * k0)) / JOLT
    A0, y0 = vstack([identity(n) / STAY, J]).tocsc(), np.r_[np.zeros(n), -j0]
    N, r = (A0.T @ A0).tocsc(), A0.T @ y0
    P = (V @ D2).tocsc()
    e = np.zeros(n)
    for _ in range(rounds):
        a = v2**2 * k0 + P @ e
        over = np.abs(a) > top
        wg = np.where(over, (4 / G) ** 2, 0.0)
        want = np.sign(a) * top - v2**2 * k0
        out = (e < lo) | (e > hi)
        we = np.where(out, 20.0**2, 0.0)
        new = spsolve((N + P.T @ diags(wg) @ P + diags(we)).tocsc(), r + P.T @ (wg * want) + we * np.clip(e, lo, hi))
        if np.abs(new - e).max() < 0.005:
            e = new
            break
        e = 0.5 * e + 0.5 * new
    return np.interp(np.arange(line.n) * line.step, at, e, period=line.length)


def moved(line: Line, e: np.ndarray) -> Line:
    q = line.p.copy()
    q[:, :2] += line.normal_at(np.arange(line.n) * line.step) * e[:, None]
    return closed_resample(q)


def follow(b: Built, line: Line) -> tuple[Line, np.ndarray, np.ndarray]:
    """The line started where s = 0, with s along the drive centreline and metres right of it for each of its points."""
    from replay.track import roll_line

    drawn = as_drawn(b.p, b.length)
    for _ in range(4):
        s, lat = on_segments(drawn, line.p[:, 0], line.p[:, 1], _track(line, drawn))
        if abs(s[0]) < 0.002:
            break
        line = roll_line(line, -float(s[0]))
    if (np.diff(np.r_[s, s[0] + b.length]) <= 0).any():
        raise ValueError("the ghosts' line does not move forward along the road")
    return line, s - s[0], lat
