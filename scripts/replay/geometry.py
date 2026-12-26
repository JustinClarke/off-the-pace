"""One race's track: centreline that starts at the timing line, and the pit lane.

From 2020 the position feed is snapped to one reference line, so along-track places are good to about 5 m. In 2018 and
2019 the feed is distorted along the track (by up to 100 m at speed, 300 m behind the safety car) and blank on the grid
and in the pit lane. For those seasons the timing line and pit lane come from a later race at the same circuit (the donor).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from scipy.ndimage import gaussian_filter1d

from .clock import Clock, make_clock
from .progress import bad_position_mask, speed_integral
from .source import Race, SkipRace, all_race_ids, load_race, schedule
from .track import Line, build_line, project, roll_line

LOCATION_ALIAS = {"Monte Carlo": "Monaco", "Yas Marina": "Yas Island", "Singapore": "Marina Bay", "Miami Gardens": "Miami"}
OLD_FEED = 2019  # last season with the distorted position feed
NOT_DONORS = {"2020_16", "2020_1"}  # Sakhir outer layout; a race whose clocks do not agree


@dataclass
class Geometry:
    line: Line
    pit: np.ndarray | None  # (n, 3) entry to exit
    pit_s: np.ndarray | None  # unwrapped s of each pit point
    line_laps: int
    line_spread: float  # p5-p95 spread of the measured timing line, metres
    donor: str | None = None
    borrowed: bool = False  # the whole line comes from the donor
    grid0: float | None = None  # s of the first grid slot, from the donor (old feed only)
    notes: list[str] = field(default_factory=list)


def lap_distance(r: Race) -> float | None:
    """Median metres of a clean lap, from integrated speed."""
    out = []
    for q in clean_laps(r).itertuples():
        ch = r.ch.get(q.Driver)
        if ch is not None and len(ch.ct) > 100:
            a, b = np.interp([q.LapStartTime, q.Time], ch.ct, speed_integral(ch))
            out.append(b - a)
    return float(np.median(out)) if out else None


def grid_front(r: Race, line: Line, c: Clock) -> float | None:
    """s of grid slot 1, from every car's place just before the start (slots are 8 m apart)."""
    v = []
    for q in r.results.itertuples():
        ch = r.ch[q.Abbreviation]
        i = int(np.searchsorted(ch.pt, c.t0 - 1))
        if q.GridPosition > 0 and 0 < i < len(ch.pt):
            s, d = project(line, ch.x[i : i + 1], ch.y[i : i + 1], [50], half=700)
            if abs(d[0]) < 5:
                v.append(s[0] + 8 * (q.GridPosition - 1))
    return float(np.median(v)) if len(v) >= 10 else None


def clean_laps(r: Race, per_driver: int = 6, n: int = 60) -> pd.DataFrame:
    """Fast, uninterrupted laps. Falls back to looser rules for races that have none."""
    L = r.laps[(r.laps.LapNumber > 1) & r.laps.LapTime.notna() & r.laps.PitInTime.isna() & r.laps.PitOutTime.isna()]
    green = L[L.TrackStatus.astype(str) == "1"]
    for t in (green, L):
        if t.Driver.nunique() >= 5 and len(t) >= 20:
            return pd.concat([g.nsmallest(per_driver, "LapTime") for _, g in t.groupby("Driver")]).nsmallest(n, "LapTime")
    return L.nsmallest(n, "LapTime")


def lap_points(r: Race, good: dict[str, np.ndarray], c: Clock) -> tuple[list, list[np.ndarray]]:
    rows, pts = [], []
    for q in clean_laps(r).itertuples():
        ch = r.ch.get(q.Driver)
        if ch is None or len(ch.pt) == 0:
            continue
        m = good[q.Driver] & (ch.pt >= q.LapStartTime - c.lap_late) & (ch.pt < q.Time - c.lap_late)
        if m.sum() < 100 or np.diff(ch.pt[m]).max() > 1.6:
            continue
        rows.append(q)
        pts.append(np.c_[ch.x[m], ch.y[m], ch.z[m]])
    return rows, pts


def location(name: str) -> str:
    return LOCATION_ALIAS.get(name, name)


def donors(r: Race, any_feed: bool = False) -> list[str]:
    """Other races at the same circuit, nearest season first; only those with the good feed unless any_feed."""
    out = []
    for y in range(2018 if any_feed else OLD_FEED + 1, 2026):
        for q in schedule(y).itertuples():
            rid = f"{y}_{int(q.RoundNumber)}"
            if rid not in {r.race_id, *NOT_DONORS} and location(str(q.Location)) == location(r.location):
                out.append((abs(y - r.season), rid))
    return [rid for _, rid in sorted(out)]


def crossing_s(r: Race, line: Line, rows: list, good: dict, c: Clock) -> np.ndarray:
    out = []
    for q in rows:
        ch = r.ch[q.Driver]
        t = q.Time - c.lap_late
        i = int(np.searchsorted(ch.pt, t))
        if i < 1 or i >= len(ch.pt) or not good[q.Driver][i - 1 : i + 1].all() or ch.pt[i] - ch.pt[i - 1] > 0.8:
            continue
        s, _ = project(line, ch.x[i - 1 : i + 1], ch.y[i - 1 : i + 1], [0, 15], half=line.length / 4)
        out.append(float(np.interp(t, ch.pt[i - 1 : i + 1], s)))
    return np.array(out)


def pit_lane(r: Race, line: Line, good: dict, c: Clock) -> tuple[np.ndarray, np.ndarray] | None:
    """Median path of normal stops, from where it leaves the track to where it joins again."""
    S, P, broken = [], [], []
    for d, g in r.laps.groupby("Driver"):
        ch = r.ch.get(d)
        if ch is None or len(ch.pt) == 0:
            continue
        g = g.set_index("LapNumber")
        for lap in g.index[g.PitInTime.notna()]:
            if lap + 1 not in g.index or not np.isfinite(g.PitOutTime.get(lap + 1, np.nan)):
                continue
            a, b = g.PitInTime[lap] - c.lap_late, g.PitOutTime[lap + 1] - c.lap_late
            if not 8 < b - a < 70:
                continue
            m = good[d] & (ch.pt > a - 7) & (ch.pt < b + 7)
            if m.sum() < 60:
                continue
            x, y, z, t = ch.x[m], ch.y[m], ch.z[m], ch.pt[m]
            cum = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(y)))]
            pred = cum - np.interp(g.Time[lap] - c.lap_late, t, cum)  # crosses the timing line inside the pit lane
            S.append(pred)
            hop = np.hypot(np.diff(x), np.diff(y))
            broken.append(bool(((hop > 30) & (hop > 1.3 * 25 * np.diff(t))).any()))  # the feed froze or jumped
            P.append(np.c_[x, y, z])
    if len(S) < 5:
        return None
    if broken.count(False) >= 5:
        S, P = [q for q, z in zip(S, broken) if not z], [q for q, z in zip(P, broken) if not z]
    s, p = np.concatenate(S), np.vstack(P)
    g = np.arange(np.percentile(s, 2), np.percentile(s, 98), 5.0)
    med = np.full((len(g), 3), np.nan)
    for i, v in enumerate(g):  # by metres driven from the line, not by place on the track: a pit lane may cut a corner off
        m = np.abs(s - v) < 6
        if m.sum() >= 4:
            med[i] = np.median(p[m], 0)
    ok = np.isfinite(med[:, 0])
    med = np.stack([np.interp(g, g[ok], med[ok, k]) for k in range(3)], 1)
    ps, d = project(line, med[:, 0], med[:, 1], g, half=200)
    ps = np.maximum.accumulate(ps)
    off = np.flatnonzero(np.abs(d) > 1.5)
    if len(off) < 10:
        return None
    run = max(np.split(off, np.flatnonzero(np.diff(off) > 6) + 1), key=len)
    a, b = max(run[0] - 2, 0), min(run[-1] + 3, len(g))
    q = med[a:b]
    return np.vstack([q[:1], gaussian_filter1d(q, 1.0, axis=0)[1:-1], q[-1:]]), ps[a:b]


def speed_fit_offset(r: Race, line: Line, c: Clock) -> float:
    """How far the timing line should move forward so that cars slow down where the track bends.

    Only for a race with the old feed and no later race to copy from (Hockenheim). Compares the field's median speed trace,
    timed from the line, with the speed the track's curvature allows. On ten races whose line is known the raw answer is
    17 m too large, give or take 12 m, so that is taken off.
    """
    n, tan = line.n, line.tangents()
    h = np.arctan2(tan[:, 1], tan[:, 0])
    bend = np.abs((np.roll(h, -5) - np.roll(h, 5) + np.pi) % (2 * np.pi) - np.pi) / (10 * line.step)
    v = np.tile(np.minimum(np.sqrt(28 / np.maximum(gaussian_filter1d(bend, 12 / line.step, mode="wrap"), 1e-5)), 85.0), 3)
    for i in range(1, len(v)):
        v[i] = min(v[i], np.sqrt(v[i - 1] ** 2 + 2 * max(1.5, 11 * (1 - v[i - 1] / 95)) * line.step))
    for i in range(len(v) - 2, -1, -1):
        v[i] = min(v[i], np.sqrt(v[i + 1] ** 2 + 2 * 35 * line.step))
    v = v[n : 2 * n]
    traces = []
    for q in clean_laps(r, 3, 40).itertuples():
        ch = r.ch.get(q.Driver)
        if ch is None or len(ch.ct) < 100:
            continue
        D = speed_integral(ch)
        t0, t1 = q.LapStartTime - c.lap_late, q.Time - c.lap_late
        a, b = np.interp([t0, t1], ch.ct, D)
        m = (ch.ct > t0 - 1) & (ch.ct < t1 + 1)
        traces.append(np.interp((np.arange(n) + 0.5) / n, (D[m] - a) / (b - a), ch.car["speed"][m]))
    if len(traces) < 8:
        return 0.0
    p = np.median(traces, 0)
    cc = np.fft.irfft(np.fft.rfft(v - v.mean()) * np.conj(np.fft.rfft(p - p.mean())), n)
    o = int(np.argmax(cc))
    return float((o - n if o > n / 2 else o) * line.step - 17.0)


def build(r: Race, c: Clock | None = None, use_donor: bool = True) -> Geometry:
    c = c or make_clock(r)
    good = {d: ~bad_position_mask(ch) for d, ch in r.ch.items()}
    rows, pts = lap_points(r, good, c)
    old = r.season <= OLD_FEED
    dg, did = None, None
    if len(pts) < 8:
        # no usable positions of its own: take the whole track from the nearest race there with the same lap length
        want = lap_distance(r)
        for rid in donors(r, any_feed=True)[:4] if use_donor else []:
            try:
                g = build(load_race(rid))
            except SkipRace:
                continue
            if want is None or abs(g.line.length / want - 1) < 0.015:
                g.donor, g.borrowed = rid, True
                return g
        raise SkipRace("too few laps with car positions to draw the track, and no other race to take it from")
    if use_donor and old:
        for rid in donors(r)[:3]:
            try:
                dr = load_race(rid)
                dg, did = build(dr, use_donor=False), rid
                dg.grid0 = grid_front(dr, dg.line, make_clock(dr))
                break
            except SkipRace:
                continue
    line = build_line(pts)
    s = crossing_s(r, line, rows, good, c)
    s0 = float(np.median(s))
    spread = float(np.percentile(s, 95) - np.percentile(s, 5))
    notes = []
    if dg is not None:
        p0 = dg.line.p[0]
        sd, dd = project(line, p0[:1], p0[1:2], [s0], half=300)
        if abs(dd[0]) < 8:
            notes.append(f"timing line from {did}: {sd[0] - s0:+.0f} m from this race's own estimate")
            s0 = float(sd[0])
        else:
            dg = None
    line = roll_line(line, s0)
    if old and dg is None:
        move = speed_fit_offset(r, line, c)
        if abs(move) < 150:
            notes.append(f"timing line moved {move:+.0f} m to match braking with corners")
            line = roll_line(line, move)
    if dg is not None and dg.pit is not None:
        ps, _ = project(line, dg.pit[:, 0], dg.pit[:, 1], dg.pit_s, half=200)
        g = Geometry(line, dg.pit, np.maximum.accumulate(ps), len(pts), spread, did, notes=notes)
        if dg.grid0 is not None:
            q = dg.line.at([dg.grid0])[0]
            g.grid0 = float(project(line, q[:1], q[1:2], [dg.grid0], half=200)[0][0])
        return g
    pl = None if old else pit_lane(r, line, good, c)
    return Geometry(line, *(pl if pl else (None, None)), len(pts), spread, None, notes=notes)
