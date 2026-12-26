"""One real lap rebuilt at a steady rate: speed samples, positions and the exact lap time, solved together.

From 2020 the source puts every car on one reference line, so only the place ALONG the lap is measured (good to about 5 m a
sample). Where the car was across the road is not known; the ghost drives the reference line.
"""

from __future__ import annotations

import numpy as np
from replay import cars as C
from replay.progress import KMH, median_filter, speed_integral
from replay.source import Channel
from replay.track import Line, project
from scipy.sparse import coo_matrix, diags, vstack
from scipy.sparse.linalg import spsolve

HZ = 25
PAD = 25  # samples solved before and after the lap, so its ends are as good as its middle
SPEED_ERR = 0.6  # m/s a sample
PLACE_ERR = 5.0  # metres a sample
BRAKE, PULL = 5.3 * 9.81, 1.7 * 9.81  # m/s2: a car's limits along the road, held softly
JERK = 120.0  # m/s3, typical


def solve(tv, v, tp, p, lap_time: float, length: float, hz: int = HZ) -> np.ndarray:
    """Metres along the line at i / hz seconds for i = -PAD .. ceil(T * hz) + PAD. Exactly 0 at t = 0 and length at t = lap_time."""
    n0 = int(np.ceil(lap_time * hz - 1e-9)) + 1
    n = n0 + 2 * PAD
    dt = 1 / hz

    def rows(t, w, diff):
        f = np.asarray(t) * hz + PAD
        i = np.clip(np.floor(f).astype(int), 0, n - 2)
        k = np.arange(len(i))
        g = f - i
        a, b = (np.full(len(i), -hz), np.full(len(i), hz)) if diff else (1 - g, g)
        return coo_matrix((np.r_[a * w, b * w], (np.r_[k, k], np.r_[i, i + 1])), shape=(len(i), n))

    robust = np.ones(len(tp))
    J = diags([-1.0, 3.0, -3.0, 1.0], [0, 1, 2, 3], shape=(n - 3, n)) * (hz**3 / JERK * np.sqrt(dt * 4))
    pin_t, pin = np.array([0.0, lap_time]), np.array([0.0, length])
    D2 = diags([1.0, -2.0, 1.0], [0, 1, 2], shape=(n - 2, n)).tocsr() * hz**2
    hold, want = np.zeros(n - 2), np.zeros(n - 2)
    for _ in range(12):
        A = vstack([diags(hold) @ D2, rows(tv, np.full(len(tv), 1 / SPEED_ERR), True), rows(tp, robust / PLACE_ERR, False), J, rows(pin_t, np.full(2, 1e3), False)]).tocsc()
        y = np.r_[hold * want, v / SPEED_ERR, p * robust / PLACE_ERR, np.zeros(n - 3), pin * 1e3]
        x = spsolve(A.T @ A, A.T @ y)
        e = np.interp(tp, (np.arange(n) - PAD) * dt, x) - p
        robust = 1 / np.sqrt(1 + (e / (2 * PLACE_ERR)) ** 2)
        a = D2 @ x
        over = (a < -BRAKE) | (a > PULL) | ((hold > 0) & ((a < -BRAKE * 0.99) | (a > PULL * 0.97)))
        hold, want = np.where(over, 0.3, 0.0), np.where(a < 0, -BRAKE, PULL)
    # the pins held to a millimetre or so; make them exact
    q = np.interp(pin_t, (np.arange(n) - PAD) * dt, x)
    return (x - q[0]) * length / (q[1] - q[0])


def rebuild(ch: Channel, good: np.ndarray, line: Line, start: float, lap_time: float, car_late: float) -> dict | None:
    """start: session time at the line. Returns samples at HZ, or None when the lap has holes."""
    end = start + lap_time
    ct = ch.ct - car_late
    m = (ct > start - 1) & (ct < end + 1)
    k = good & (ch.pt > start) & (ch.pt < end)
    if m.sum() < lap_time * 2 or k.sum() < lap_time * 2:
        return None
    if np.diff(np.r_[start, ch.pt[k], end]).max() > 2.0 or np.diff(ct[m]).max() > 1.8:
        return None
    D = speed_integral(ch)
    a, b = np.interp([start, end], ct, D)
    ratio = (b - a) / line.length  # the car's own speed reading against the line's length
    if abs(ratio - 1) > 0.03:
        return None
    pred = (np.interp(ch.pt[k], ct, D) - a) / ratio
    s, d = project(line, ch.x[k], ch.y[k], pred, 150)
    s, d = project(line, ch.x[k], ch.y[k], pred + median_filter(s - pred, 15), 60)
    tv, v = ct[m] - start, ch.car["speed"][m] * KMH / ratio
    x = solve(tv, v, ch.pt[k] - start, s, lap_time, line.length)
    n = int(np.ceil(lap_time * HZ - 1e-9)) + 1
    speed = (np.roll(x, -1) - np.roll(x, 1))[PAD : PAD + n] * HZ / 2
    x = x[PAD : PAD + n]
    t = np.arange(n) / HZ
    if speed.min() < 8 or np.abs(np.diff(speed)).max() * HZ > 80 or np.sqrt(np.mean((np.interp(tv, t, speed) - v)[(tv >= 0) & (tv <= lap_time)] ** 2)) > 2.5:
        return None  # its positions and its speed tell different stories
    near = lambda q: q[np.abs(ct[:, None][m] - start - t[None]).argmin(0)]  # noqa: E731
    thr = ch.car["throttle"][m]
    ok = thr <= 100  # 104 is the source's 'no value'
    return dict(
        u=x, v=speed, throttle=np.interp(t, tv[ok], thr[ok]) / 100 if ok.any() else np.zeros(n),
        brake=(near(ch.car["brake"][m]) > 0).astype(int), gear=np.clip(near(ch.car["gear"][m]), 1, 8).astype(int),
        drs=(near(C.decode_drs(ch.car["drs"])[m]) == 2).astype(int),
        speed_rms=float(np.sqrt(np.mean((np.interp(tv, t, speed) - v)[(tv >= 0) & (tv <= lap_time)] ** 2))),
        place_rms=float(np.sqrt(np.mean((np.interp(ch.pt[k] - start, t, x) - s) ** 2))),
        place_max=float(np.abs(np.interp(ch.pt[k] - start, t, x) - s).max()), ratio=ratio, off_line=float(np.percentile(np.abs(d), 99)))
