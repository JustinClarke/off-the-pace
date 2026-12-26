"""The road to drive on: surveyed where the survey fits the cars, estimated round the racing line where it does not."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from replay.track import Line, closed_resample, project
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

from .survey import CAR_HALF, Road, match

SPACING = 5.0
SMALL = 2.5  # metres: the most the road is widened because the cars were there
MOVED = 6.0  # metres: a car further out than this means the road was rebuilt since the survey, not that the survey was a little off
BLEND = 60.0  # metres to go from surveyed to estimated road


@dataclass
class Built:
    p: np.ndarray  # (n, 3) even points on the middle of the road, starting at the start line
    left: np.ndarray
    right: np.ndarray
    length: float
    source: str
    s_of_u: np.ndarray  # for each racing-line point (1 m apart): s along the drive centreline, 0 .. length
    lat_of_u: np.ndarray  # and metres RIGHT of it
    notes: dict = field(default_factory=dict)


def curvature(p: np.ndarray, step: float, sigma: float = 3.0) -> np.ndarray:
    """1 / radius of a closed line, + = left."""
    q = gaussian_filter1d(p[:, :2], sigma / step, axis=0, mode="wrap") if sigma else p[:, :2]
    d = (np.roll(q, -1, 0) - np.roll(q, 1, 0)) / (2 * step)
    e = (np.roll(q, -1, 0) - 2 * q + np.roll(q, 1, 0)) / step**2
    return (d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0]) / np.maximum(np.hypot(d[:, 0], d[:, 1]) ** 3, 1e-9)


def _runs(on: np.ndarray) -> list[tuple[int, int]]:
    """[a, b) of each true stretch of a closed mask; b may pass the end."""
    n = len(on)
    if on.all():
        return [(0, n)]
    if not on.any():
        return []
    k = int(np.flatnonzero(~on)[0])
    e = np.flatnonzero(np.diff(np.r_[False, np.roll(on, -k), False].astype(int)))
    return [(int(a + k), int(b + k)) for a, b in zip(e[::2], e[1::2])]


def _smooth01(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def as_drawn(p: np.ndarray, length: float) -> Line:
    """The centreline the game makes of these points: buildTrack samples every 2 m and blurs with sigma 4 m."""
    n = int(round(length / 2))
    f = np.arange(n) * len(p) / n
    i = np.floor(f).astype(int)
    w = (f - i)[:, None]
    q = p[i] * (1 - w) + p[(i + 1) % len(p)] * w
    q = gaussian_filter1d(q, 4 / (length / n), axis=0, mode="wrap")
    return Line(q, length)


def on_segments(line: Line, x: np.ndarray, y: np.ndarray, s_pred: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """project(), but smooth between the line's points: s and metres RIGHT of the line, by Newton steps on the curve."""
    s, d = project(line, x, y, s_pred, half=40.0)
    tan = line.tangents()
    bend = curvature(line.p, line.step, 0)
    for _ in range(25):
        f = np.mod(s, line.length) / line.step
        i = np.floor(f).astype(int) % line.n
        w = (f - np.floor(f))[:, None]
        t = tan[i] * (1 - w) + tan[(i + 1) % line.n] * w
        t /= np.hypot(t[:, 0], t[:, 1])[:, None]
        c = line.at(s)
        dx, dy = x - c[:, 0], y - c[:, 1]
        d = -dx * t[:, 1] + dy * t[:, 0]
        # inside a bend a small step sideways of the car is a big one along the line
        s = s + np.clip((dx * t[:, 0] + dy * t[:, 1]) / np.clip(1 - bend[i] * d, 0.3, 3), -1, 1)
    return s, -d


def nudge(step: float, over_left: np.ndarray, over_right: np.ndarray, reach: float = 45.0) -> np.ndarray:
    """Metres to slide the survey left at each point so the cars come inside its edges. over_left and over_right: how far past
    each edge they are (negative = inside). Bends over about reach metres, so the road never gets a kink of its own."""
    h = 10.0
    n = int(round(len(over_left) * step / h))
    k = max(1, len(over_left) // n)
    cut = lambda a: np.array([a[i : i + k].max() for i in (np.arange(n) * len(a) // n)])  # noqa: E731
    lo, hi = cut(over_left), -cut(over_right)  # want lo <= x <= hi
    D = np.roll(np.eye(n), 1, 1) + np.roll(np.eye(n), -1, 1) - 2 * np.eye(n)
    A = 0.01 * np.eye(n) + (reach / h) ** 4 * 0.1 * D.T @ D
    x = np.zeros(n)
    for _ in range(40):
        low, high = x < lo, x > hi
        w = low.astype(float) + high
        new = np.linalg.solve(A + np.diag(w), low * lo + high * hi)
        if np.abs(new - x).max() < 0.01:
            break
        x = (x + new) / 2
    return np.interp(np.arange(len(over_left)) * len(x) / len(over_left), np.arange(n), new, period=n)


def unkink(road: Line) -> Line:
    """Rounds the middle where the survey turns tighter than the road is wide (columns x, y, width left, width right). The edges
    stay where they were: what the middle moves to one side comes off that side's width. Otherwise the inside edge folds over
    itself, and a car on the inside covers no ground along the middle."""
    p = road.p
    k = curvature(p, road.step, 1.5)
    inside = np.where(k > 0, p[:, 2], p[:, 3])
    tight = gaussian_filter1d(maximum_filter1d(np.clip(np.abs(k) * (inside + 4) - 0.8, 0, 0.5) * 2, 25, mode="wrap"), 8, mode="wrap")
    if tight.max() < 0.02:
        return road
    q = p[:, :2] * (1 - tight[:, None]) + gaussian_filter1d(p[:, :2], 8 / road.step, axis=0, mode="wrap") * tight[:, None]
    nrm = road.normal_at(np.arange(road.n) * road.step)
    left = ((q - p[:, :2]) * nrm).sum(1)
    return closed_resample(np.c_[q, p[:, 2] - left, p[:, 3] + left])


def estimate(line: Line, half: float, model: np.ndarray | None) -> tuple[np.ndarray, np.ndarray]:
    """A road round the racing line where nothing was measured: points on its middle and how far left of them the cars drive."""
    from .assume import car_side

    lat = car_side(line, model) * max(half - CAR_HALF - 0.4, 0.5)
    k = curvature(line.p, line.step, 5)
    # the middle lies at -lat along the left normal; never past the centre of the bend
    lat = np.where(-lat * k > 0, np.sign(lat) * np.minimum(np.abs(lat), 0.45 / np.maximum(np.abs(k), 1e-4)), lat)
    lat = gaussian_filter1d(lat, 8 / line.step, mode="wrap")
    q = line.p[:, :2] - line.normal_at(np.arange(line.n) * line.step) * lat[:, None]
    return q, lat


def build(line: Line, survey: Road | None, half: float, model: np.ndarray | None = None) -> Built:
    """line: the race's own racing line (about 1 m), starting at the start line. half: assumed half width where not surveyed."""
    u = np.arange(line.n) * line.step
    notes: dict = {}
    if survey is None:
        q, _ = estimate(line, half, model)
        wl = wr = np.full(line.n, half)
        source = "estimated"
    else:
        s, d = match(line, survey.line)
        f = np.mod(s, survey.line.length)
        sg = np.arange(survey.line.n) * survey.line.step
        sl = np.interp(f, sg, survey.left, period=survey.line.length)
        sr = np.interp(f, sg, survey.right, period=survey.line.length)
        out = np.maximum(d - (sl - CAR_HALF), -d - (sr - CAR_HALF))
        notes["survey_out_pct"] = round(100 * float((out > 0).mean()), 1)
        notes["survey_out_max"] = round(float(out.max()), 1)
        rebuilt = np.zeros(line.n, bool)
        for a, e in _runs(out > 1.0):
            g = np.arange(a, e) % line.n
            if out[g].max() > MOVED:
                rebuilt[g] = True
        bad = maximum_filter1d(rebuilt.astype(int), int(40 / line.step) | 1, mode="wrap") > 0
        # elsewhere the survey is a metre or two off its place: slide it, smoothly, to where the cars fit on it
        slide = nudge(line.step, np.where(bad, -9.0, d - (sl - CAR_HALF)), np.where(bad, -9.0, -d - (sr - CAR_HALF)))
        d = d - slide
        out = np.maximum(d - (sl - CAR_HALF), -d - (sr - CAR_HALF))
        notes["slid_p95"], notes["slid_max"] = round(float(np.percentile(np.abs(slide), 95)), 1), round(float(np.abs(slide).max()), 1)
        bad |= maximum_filter1d((out > SMALL).astype(int), int(80 / line.step) | 1, mode="wrap") > 0
        zones = _runs(bad)
        source = "part-surveyed" if zones else "surveyed"
        notes["rebuilt"] = [(round(a * line.step), round(b * line.step)) for a, b in zones]
        # what is left: widen a little, because the cars themselves show the road goes on
        grow = lambda need: gaussian_filter1d(maximum_filter1d(np.clip(need, 0, SMALL), int(30 / line.step) | 1, mode="wrap"), 8 / line.step, mode="wrap")  # noqa: E731
        sl = sl + grow(d - (sl - CAR_HALF))
        sr = sr + grow(-d - (sr - CAR_HALF))
        notes["widened_m"] = round(float(((out > 0.1) & ~bad).sum() * line.step))
        notes["widened_max"] = round(float(np.where(bad, 0, out).max()), 1)
        # surveyed stretches keep every survey point; in between, points for each metre of racing line
        w = np.zeros(line.n)
        for a, b in zones:
            g = np.arange(a - int(BLEND / line.step), b + int(BLEND / line.step))
            e = np.minimum(_smooth01((g - g[0]) * line.step / BLEND), _smooth01((g[-1] - g) * line.step / BLEND))
            w[g % line.n] = np.maximum(w[g % line.n], e)
        nrm = line.normal_at(u)
        base = line.p[:, :2] - nrm * d[:, None]
        if zones:
            eq, _ = estimate(line, half, model)
            q = base * (1 - w[:, None]) + eq * w[:, None]
            wl, wr = sl * (1 - w) + half * w, sr * (1 - w) + half * w
            notes["estimated_pct"] = round(100 * float((w > 0.5).mean()), 1)
        else:
            # the survey's own points: projecting the racing line would thin them out on the inside of a bend
            su = s - s[0]
            sg = np.arange(survey.line.n) * survey.line.step
            q = survey.line.at(s[0] + sg)[:, :2] + survey.line.normal_at(s[0] + sg) * np.interp(sg, su, slide, period=survey.line.length)[:, None]
            wl = np.interp(np.arange(survey.line.n) * survey.line.step, su, sl, period=survey.line.length)
            wr = np.interp(np.arange(survey.line.n) * survey.line.step, su, sr, period=survey.line.length)
    # one smooth closed line, then its start at the foot of the race's start point
    q = gaussian_filter1d(q, 2.0, axis=0, mode="wrap")
    dense = closed_resample(np.c_[q, wl, wr])
    dense = unkink(dense)
    c = Line(np.c_[dense.p[:, :2], np.zeros(dense.n)], dense.length)
    ws = np.arange(c.n) * c.step
    n = int(round(c.length / SPACING))
    s0 = 0.0
    for _ in range(4):  # the start is the foot of the replay's start point on the line as the game will draw it
        g = s0 + np.arange(n) * c.length / n
        p5 = c.at(g)
        length = float(np.hypot(*np.diff(np.vstack([p5, p5[:1]])[:, :2], axis=0).T).sum())
        drawn = as_drawn(p5, length)
        s, lat = on_segments(drawn, line.p[:, 0], line.p[:, 1], _track(line, drawn))
        s0 += float(s[0])
    s = s - s[0]
    if (np.diff(np.r_[s, length]) <= 0).any():
        raise ValueError("the racing line does not move forward along the road")
    at = lambda v: np.interp(np.mod(g, c.length), ws, v, period=c.length)  # noqa: E731
    left, right = at(dense.p[:, 2]), at(dense.p[:, 3])
    p5[:, 2] = np.interp(np.arange(n) * length / n, s, line.p[:, 2], period=length)
    return Built(p5, left, right, length, source, s, lat, notes)


def _track(line: Line, road: Line) -> np.ndarray:
    return match(line, road)[0]


def s_at(b: Built, line: Line, u) -> np.ndarray:
    """Racing-line metres (any real, wraps) to metres along the drive centreline, unwrapped the same way."""
    u = np.asarray(u, float)
    lap = np.floor(u / line.length)
    return np.interp(u - lap * line.length, np.r_[np.arange(line.n) * line.step, line.length], np.r_[b.s_of_u, b.length]) + lap * b.length


def lat_at(b: Built, line: Line, u) -> np.ndarray:
    return np.interp(np.mod(u, line.length), np.arange(line.n) * line.step, b.lat_of_u, period=line.length)


def racing_line(b: Built) -> np.ndarray:
    n = len(b.p)
    return np.interp(np.arange(n) * b.length / n, b.s_of_u, b.lat_of_u, period=b.length)
