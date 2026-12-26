"""Every car on one shared time grid: progress, x, y, flags and the car channels."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

from .clock import Clock
from .geometry import OLD_FEED, Geometry, clean_laps
from .progress import KMH, Anchors, Fit, bad_position_mask, fit_positions, median_filter, predict, speed_integral
from .source import Channel, Race

HZ = 4
T_BEFORE = 60.0  # seconds shown before lights out
T_AFTER = 12.0  # seconds shown after the last car takes the flag
MAX_GAP = 20.0  # beyond this, with neither positions nor speed, the car is missing (lap times still pin shorter gaps)
KEEP_RETIRED = 10.0  # a stopped car stays on the map this long
PIT, STOPPED, INTERP = 1, 2, 4
TOP_SPEED = 372.0  # km/h; no correction may push a car past this
CATCH_UP = 8.0  # m/s; how fast a position correction may pull a car away from its own recorded speed
PREDICT_MAX = 60.0  # metres of timing-line error we are willing to spread over a lap


@dataclass
class Car:
    code: str
    progress: np.ndarray
    x: np.ndarray
    y: np.ndarray
    flags: np.ndarray
    retired_t: float | None
    line_err: np.ndarray  # metres between the position fit and each on-track timing-line stamp, less the car's own steady offset
    offset: np.ndarray  # metres off the centreline, each good sample out of the pits
    channels: dict[str, np.ndarray] = field(default_factory=dict)
    has_telemetry: bool = False
    rough: np.ndarray | None = None  # samples with no position for over 1.5 s: too vague to say who passed whom
    steady: float = 0.0  # metres its positions and lap stamps differ by, the same all race


@dataclass
class Field:
    t: np.ndarray
    t_start: float
    t_end: float
    cars: dict[str, Car]
    car_late: float  # car data runs this much later than positions; already removed
    late_iqr: tuple[float, float] | None
    warp: float  # largest along-track distortion removed from the old position feed, metres
    dropped: int = 0  # timing-line stamps left out as wrong
    dead_laps: int = 0  # laps with no car data, filled from a similar car
    old_late: dict = field(default_factory=dict)
    late_laps: list[int] = field(default_factory=list)  # laps where every car's position was late; speed used instead
    rejected: int = 0  # crossings where the position feed was wrong and speed was used instead


def valid_end(g: pd.DataFrame) -> np.ndarray:
    """Which laps of one driver (sorted) have a real end time. The source invents one for the lap a car did not finish."""
    ok = np.isfinite(g.Time.to_numpy())
    if len(g):
        q = g.iloc[-1]
        if not np.isfinite(q.LapTime) and not np.isfinite(q.Sector3SessionTime):
            ok[-1] = False
        if not np.isfinite(q.LapTime) and abs(q.Time - q.LapStartTime - 150) < 0.02:
            ok[-1] = False
    return ok


def add_lap_times(r: Race, c: Clock) -> None:
    """Adds t0/t1 (race time, stamps corrected) to r.laps, NaN where the lap has no real end; fills lead-lap finishers' last lap."""
    L = r.laps
    L["t0"] = L.LapStartTime - c.lap_late - c.t0
    L["t1"] = L.Time - c.lap_late - c.t0
    L.loc[L.LapNumber == 1, "t0"] = 0.0
    for _, g in L.groupby("Driver"):
        bad = g.index[~valid_end(g)]
        L.loc[bad, "t1"] = np.nan
    # laps that only exist because the source kept counting after the flag
    ghost = L.index[L.t1.isna() & (L.LapNumber > r.results.Laps.max())] if r.results.Laps.notna().any() else []
    L.drop(index=ghost, inplace=True)
    res = r.results.sort_values("Position")
    win = L[L.Driver == res.Abbreviation.iloc[0]]
    if len(win) and pd.notna(win.t1.iloc[-1]):
        for q in res.iloc[1:].itertuples():
            g = L[L.Driver == q.Abbreviation]
            if len(g) and g.LapNumber.iloc[-1] == win.LapNumber.iloc[-1] and np.isnan(g.t1.iloc[-1]) and pd.notna(q.Time):
                gap = q.Time.total_seconds()
                if 0 < gap < 200:
                    L.loc[g.index[-1], "t1"] = win.t1.iloc[-1] + gap


def anchors(g: pd.DataFrame) -> Anchors:
    m = g.t1.notna().to_numpy()
    lap, t = g.LapNumber.to_numpy(float)[m], g.t1.to_numpy()[m]
    keep = np.r_[True, np.diff(t) > 0] if len(t) else m[:0]
    return Anchors(lap[keep], t[keep])


def pit_windows(g: pd.DataFrame, c: Clock) -> list[tuple[int, float, float]]:
    """(in-lap, time in, time out); time out is inf when the car never came back."""
    out = []
    k = g.set_index("LapNumber")
    for lap in k.index[k.PitInTime.notna()]:
        a = k.PitInTime[lap] - c.lap_late - c.t0
        later = k.PitOutTime[(k.index > lap) & k.PitOutTime.notna()]
        b = later.iloc[0] - c.lap_late - c.t0 if len(later) else np.inf
        if b > a:
            out.append((int(lap), float(a), float(b)))
    return out


def measure_car_late(r: Race, geo: Geometry, c: Clock, good: dict) -> tuple[float, tuple[float, float] | None]:
    """Seconds the car data trails the positions. Within a clean lap, position = distance(t + late), so the residual grows
    with speed; regress it out."""
    from .track import project

    de = []
    for q in clean_laps(r, 4, 40).itertuples():
        ch = r.ch.get(q.Driver)
        if ch is None or len(ch.pt) == 0 or len(ch.ct) == 0:
            continue
        a, b = q.LapStartTime - c.lap_late, q.Time - c.lap_late
        m = good[q.Driver] & (ch.pt > a + 1) & (ch.pt < b - 1)
        if m.sum() < 100:
            continue
        D = speed_integral(ch)
        Da, Db = np.interp([a, b], ch.ct, D)
        S = np.interp(ch.pt[m], ch.ct, D) - Da
        v = np.interp(ch.pt[m], ch.ct, ch.car["speed"]) * KMH
        s, _ = project(geo.line, ch.x[m], ch.y[m], S / (Db - Da) * geo.line.length, 150)
        k = np.linalg.lstsq(np.c_[S, v, np.ones(len(S))], s, rcond=None)[0]
        de.append(k[1] / k[0])
    if len(de) < 6:
        return 0.0, None
    q1, med, q3 = np.percentile(de, [25, 50, 75])
    return float(med), (float(q1), float(q3))


def measure_old_lates(r: Race, laps: dict, c: Clock, bins: int = 300) -> dict[str, float]:
    """2018-19: how much later one car's data runs than the field's, in seconds.

    The positions cannot tell (they are distorted), so compare where on the lap each car brakes: slide its speed trace in time
    until it fits the field's median trace.
    """
    grid = (np.arange(bins) + 0.5) / bins
    shifts = np.arange(-1.0, 1.01, 0.05)
    prof: dict[str, np.ndarray] = {}
    for d, g in laps.items():
        ch = r.ch.get(d)
        if ch is None or len(ch.ct) < 500:
            continue
        ct, D, v = ch.ct - c.t0, speed_integral(ch), ch.car["speed"]
        ok = g[(g.LapNumber > 1) & g.LapTime.notna() & g.PitInTime.isna() & g.PitOutTime.isna() & (g.TrackStatus.astype(str) == "1") & g.t1.notna()]
        ok = ok.nsmallest(10, "LapTime")
        if len(ok) < 4:
            continue
        rows = np.empty((len(shifts), len(ok), bins))
        for i, sh in enumerate(shifts):
            for j, q in enumerate(ok.itertuples()):
                m = (ct - sh > q.t0 - 1) & (ct - sh < q.t1 + 1)
                a, b = np.interp([q.t0, q.t1], ct - sh, D)
                rows[i, j] = np.interp(grid, (D[m] - a) / (b - a), v[m])
        prof[d] = np.median(rows, 1)
    if len(prof) < 6:
        return {}
    mid = len(shifts) // 2
    best = {d: mid for d in prof}
    for _ in range(3):
        ref = np.median([prof[d][best[d]] for d in prof], 0)
        best = {d: int(np.argmin([np.mean((x - x.mean() - ref + ref.mean()) ** 2) for x in prof[d]])) for d in prof}
    centre = np.median([shifts[k] for k in best.values()])
    return {d: float(np.clip(shifts[k] - centre, -0.8, 0.8)) for d, k in best.items()}


def dead_spans(a: Anchors, da: np.ndarray, length: float) -> list[tuple[float, float]]:
    """Stretches between line crossings where the car data covers far less than the distance driven: the feed was dead."""
    if len(a.t) < 2:
        return []
    short = np.diff(da) < 0.8 * np.diff(a.lap) * length
    return [(float(a.t[i]), float(a.t[i + 1])) for i in np.flatnonzero(short)]


def borrow_shape(t: np.ndarray, t0: float, t1: float, lap0: float, lap1: float, others: list[Anchors], shapes: list[np.ndarray]) -> np.ndarray | None:
    """Progress between two crossings, copied from the car that crossed at the most similar times, stretched to fit."""
    best = None
    if t0 == 0.0 and lap1 == 1:  # from the grid: every car has its own starting place
        for a, u in zip(others, shapes):
            if len(a.t) and a.lap[0] == 1 and (best is None or abs(a.t[0] - t1) < best[0]):
                best = (abs(a.t[0] - t1), a.t[0], u)
        if best is None:
            return None
        _, x1, u = best
        m = (t >= 0) & (t <= t1)
        g = np.interp(0.0, t, u)
        return lap0 + (np.interp(t[m] * x1 / t1, t, u) - g) * (1 - lap0) / (1 - g)
    for a, u in zip(others, shapes):
        i, j = np.flatnonzero(a.lap == lap0), np.flatnonzero(a.lap == lap1)
        if len(i) and len(j):
            x0, x1 = a.t[i[0]], a.t[j[0]]
            cost = abs(x0 - t0) + abs(x1 - t1)
            if best is None or cost < best[0]:
                best = (cost, x0, x1, u)
    if best is None:
        return None
    _, x0, x1, u = best
    m = (t >= t0) & (t <= t1)
    return np.interp(x0 + (t[m] - t0) * (x1 - x0) / (t1 - t0), t, u)


def retirement(ch: Channel, t: np.ndarray, last_line: float, t_end: float, pits: list, reds: list) -> float:
    """When a car that did not finish stopped running (race time). t = car sample times."""
    m = (t >= last_line) & (t <= t_end)
    tt, v = t[m], ch.car["speed"][m]
    mov = np.flatnonzero(v > 10)
    if len(mov) == 0:
        return float(min(last_line + 1, t_end))
    mt = tt[mov]
    for a, b in zip(mt[:-1], mt[1:]):
        # parked for two minutes with no red flag on: it was over, whatever moved the car later
        if b - a > 120 and not any(r0 < b and r1 > a for r0, r1 in reds):
            return float(a)
    return float(mt[-1])


def sample_channels(ch: Channel, ct: np.ndarray, t: np.ndarray, season: int, dead: np.ndarray, max_gap: float = 2.5) -> dict:
    out = {
        "speed": np.full(len(t), 65535, np.uint16), "rpm": np.full(len(t), 65535, np.uint16),
        **{k: np.full(len(t), 255, np.uint8) for k in ("throttle", "brake", "gear", "drs")},
    }
    if len(ct) < 2:
        return out
    j = np.clip(np.searchsorted(ct, t), 1, len(ct) - 1)
    ok = (t >= ct[0]) & (t <= ct[-1]) & (ct[j] - ct[j - 1] <= max_gap) & ~dead
    near = np.where(t - ct[j - 1] <= ct[j] - t, j - 1, j)
    lin = lambda k: np.interp(t, ct, ch.car[k])  # noqa: E731
    out["speed"][ok] = np.clip(np.round(lin("speed")[ok] * 10), 0, 5000)
    out["rpm"][ok] = np.clip(np.round(lin("rpm")[ok]), 0, 20000)
    thr = ch.car["throttle"][near]
    m = ok & (thr <= 100)  # 104 is the source's 'no value'
    pair = (ch.car["throttle"][j] <= 100) & (ch.car["throttle"][j - 1] <= 100)
    out["throttle"][m] = np.clip(np.round(np.where(pair, lin("throttle"), thr)[m]), 0, 100)
    out["brake"][ok] = (ch.car["brake"][near][ok] > 0).astype(np.uint8)
    g = ch.car["gear"][near]
    m = ok & (g >= 0) & (g <= 8)
    out["gear"][m] = g[m]
    if season <= 2025:
        out["drs"][ok] = decode_drs(ch.car["drs"])[near][ok]
    return out


def decode_drs(code: np.ndarray) -> np.ndarray:
    """0/1 closed, 8 available, 10/12/14 open. The rare other codes are changes in progress: keep the last known state."""
    s = pd.Series(np.nan, index=range(len(code)))
    s[np.isin(code, (0, 1))] = 0
    s[code == 8] = 1
    s[np.isin(code, (10, 12, 14))] = 2
    return s.ffill().fillna(0).to_numpy(np.uint8)


def smooth_residual(pt: np.ndarray, r: np.ndarray, sigma_s: float = 0.8) -> np.ndarray:
    if len(r) < 5:
        return r
    r = median_filter(r, 7)
    dt = np.median(np.diff(pt))
    return gaussian_filter1d(r, sigma_s / dt, mode="nearest")


def wrong_anchors(da: np.ndarray, lap: np.ndarray, lap_dist: float, tol_m: float = 80.0) -> np.ndarray:
    """Line stamps that are themselves wrong: the distance driven is too short on one side and too long on the other by about
    the same amount, so the two laps together are normal."""
    bad = np.zeros(len(da), bool)
    if len(da) < 3:
        return bad
    e = np.diff(da) - np.diff(lap) * lap_dist
    a, b = e[:-1], e[1:]
    bad[1:-1] = (np.abs(a) > tol_m) & (np.abs(b) > tol_m) & (np.abs(a + b) < 0.35 * np.minimum(np.abs(a), np.abs(b)))
    return bad


def warp_table(fits: list[tuple[np.ndarray, np.ndarray]], n: int = 200) -> np.ndarray:
    """Median along-track error by place on the lap (fraction, error), over the whole field's clean running."""
    f = np.concatenate([a for a, _ in fits])
    r = np.concatenate([b for _, b in fits])
    b = np.clip((np.mod(f, 1) * n).astype(int), 0, n - 1)
    med = pd.Series(r).groupby(b).median().reindex(range(n)).interpolate(limit_direction="both").to_numpy()
    return gaussian_filter1d(med, 0.7, mode="wrap")


def spread_errors(t: np.ndarray, at: np.ndarray, err: np.ndarray, in_pit: list[tuple[float, float] | None],
                  at_start: float | None = None) -> np.ndarray:
    """The correction over time that brings progress back to each timing-line stamp.

    Out on track the error changes slowly, so it is joined up from crossing to crossing. A car that crosses in the pit lane
    is on a different path and can be 100 m out there: that part stays around its pit visit, with at least 12 s to build up so
    that the car never has to run backwards where the pit entry is right at the line. at_start is the error on the grid, where
    the car's place is known best: what is measured at the end of lap 1 must not be carried back to it.
    """
    road = np.array([w is None for w in in_pit], bool)
    x, y = at[road], err[road]
    if at_start is not None:
        x, y = np.r_[0.0, x], np.r_[at_start, y]
    base = lambda q: np.interp(q, x, y) if len(x) else np.zeros(np.shape(q))  # noqa: E731
    out = base(t)
    for k, w in enumerate(in_pit):
        if w is None:
            continue
        x0, x1 = min(w[0], at[k] - 12), max(min(w[1], at[k] + 20), at[k] + 1)
        out = out + np.interp(t, [x0, at[k], x1], [0, err[k] - float(base(at[k])), 0], left=0, right=0)
    return out


def without_stalls(t: np.ndarray, res: np.ndarray, tol: float = 10.0, window_s: float = 8.0) -> np.ndarray:
    """The position feed sometimes stops for a second or two and then jumps to catch up. Those samples leave the running median
    by more than tol metres; the residual is joined up across them, so speed alone carries the car."""
    if len(res) < 9:
        return res
    k = int(window_s / max(np.median(np.diff(t)), 0.05)) | 1
    good = np.abs(res - median_filter(res, k)) <= tol
    return np.interp(t, t[good], res[good]) if good.sum() > 1 else res


def limit_correction(c: np.ndarray, rate: np.ndarray, dt: float, pins: np.ndarray, hold: int | None = None) -> np.ndarray:
    """The closest correction to c (metres) that never changes faster than rate (m/s, per sample) and is 0 at the pins (sample
    positions of the timing-line stamps, may be fractional). Catch-up is spread evenly before and after. At sample hold (the grid at
    lights out) c is kept exactly."""
    tau = np.r_[0, np.cumsum((rate[1:] + rate[:-1]) / 2 * dt)]
    hi = np.minimum(np.minimum.accumulate(c - tau) + tau, np.minimum.accumulate((c + tau)[::-1])[::-1] - tau)
    lo = np.maximum(np.maximum.accumulate(c + tau) - tau, np.maximum.accumulate((c - tau)[::-1])[::-1] + tau)
    out = (hi + lo) / 2
    if len(pins):
        at = np.sort(np.interp(pins, np.arange(len(c)), tau))
        j = np.searchsorted(at, tau)
        room = np.minimum(np.abs(tau - at[np.clip(j - 1, 0, len(at) - 1)]), np.abs(tau - at[np.clip(j, 0, len(at) - 1)]))
        out = np.clip(out, -room, room)
    if hold is not None:
        out = np.clip(out, c[hold] - np.abs(tau - tau[hold]), c[hold] + np.abs(tau - tau[hold]))
    return out


def repair_stamps(r: Race, f: Field, length: float, least: float = 40.0) -> list[str]:
    """Single lap ends that contradict the car's own running (a crossing the source missed is stamped a whole lap late, say).

    Progress already ignores them; this puts the time the car really crossed into the lap table, clears the lap time built on the
    wrong stamp, and ranks that lap again. Returns what was changed.
    """
    out, laps = [], set()
    for d, car in f.cars.items():
        ok = np.isfinite(car.progress)
        if ok.sum() < 100:
            continue
        t, u = f.t[ok], car.progress[ok]
        L = r.laps[r.laps.Driver == d]
        for i, q in zip(L.index, L.itertuples()):
            j = int(np.searchsorted(t, q.t1)) if np.isfinite(q.t1) else 0
            if not 0 < j < len(t) or t[j] - t[j - 1] > 1:  # no data there to say better
                continue
            if q.t1 > t[-1] - 1 or abs(np.interp(q.t1, t, u) - q.LapNumber) * length < least:
                continue
            k = int(np.searchsorted(u, q.LapNumber))
            real = float(np.interp(q.LapNumber, u[k - 1 : k + 1], t[k - 1 : k + 1])) if 0 < k < len(u) else np.nan
            r.laps.loc[i, ["t1", "LapTime"]] = real, np.nan
            r.laps.loc[(r.laps.Driver == d) & (r.laps.LapNumber == q.LapNumber + 1), ["t0", "LapTime"]] = real, np.nan
            out.append(f"{d} lap {q.LapNumber}")
            laps.add(q.LapNumber)
    for n in laps:
        m = r.laps.LapNumber == n
        r.laps.loc[m, "Position"] = r.laps.t1[m].rank(method="first")
    return out


def confirmed(stamp_gap: float, official_gap: float, shift: float) -> bool:
    """Does the official gap to the winner differ from the stamped one by this shift? Time penalties come in steps of 5 s."""
    late = stamp_gap - official_gap
    late -= 5 * round((late - shift) / 5)
    return abs(late - shift) < 0.4 and abs(shift) > 0.5


def move_late_stamps(r: Race, f: Field, length: float, least: float = 40.0) -> list[str]:
    """A few cars have every lap stamp the same distance late or early (175 m for one in 2023) while their positions and braking
    points are right. The official finishing gap has to show the same shift; without that the positions are the ones to doubt. Moves those stamps to when the car really reached the line. Returns the cars changed."""
    out = []
    res = r.results.sort_values("Position")
    official = {q.Abbreviation: q.Time.total_seconds() for q in res.iloc[1:].itertuples() if pd.notna(q.Time)}
    winner = r.laps[r.laps.Driver == res.Abbreviation.iloc[0]].t1.max()
    for d, car in f.cars.items():
        ok = np.isfinite(car.progress)
        if abs(car.steady) < least or ok.sum() < 100:
            continue
        L = r.laps[r.laps.Driver == d]
        real = np.interp(L.LapNumber.to_numpy(float) - car.steady / length, car.progress[ok], f.t[ok])
        shift = float(np.nanmedian(L.t1 - real))
        if d not in official or not confirmed(float(L.t1.max() - winner), official[d], shift):
            continue
        r.laps.loc[L.index, "t1"] = np.where(L.t1.notna(), real, np.nan)
        before = dict(zip(L.LapNumber, real))
        r.laps.loc[L.index, "t0"] = [t0 if k == 1 else before.get(k - 1, t0) for k, t0 in zip(L.LapNumber, L.t0)]
        out.append(d)
    if out:  # the per-lap order in the source comes from the same stamps, so it was wrong around these cars too
        r.laps["Position"] = r.laps.groupby("LapNumber").t1.rank(method="first")
    return out


def resting_place(ch: Channel, line, t0: float) -> tuple[float, float] | None:
    """Where the car stood still for longest around the start, for a race whose position clock is late there."""
    from .track import project

    m = (ch.pt > t0 - 30) & (ch.pt < t0 + 40)
    if m.sum() < 20:
        return None
    x, y, t = ch.x[m], ch.y[m], ch.pt[m]
    a = np.r_[0, np.flatnonzero(np.hypot(np.diff(x), np.diff(y)) > 0.3) + 1]
    b = np.r_[a[1:], len(x)]
    k = int(np.argmax(t[b - 1] - t[a]))
    if t[b[k] - 1] - t[a[k]] < 3:
        return None
    s, d = project(line, x[a[k] : a[k] + 1], y[a[k] : a[k] + 1], [0.0], half=700)
    return float(s[0]), float(d[0])


def shared_faults(work: dict, length: float, pits: dict | None = None, limit: float = PREDICT_MAX) -> list[int]:
    """The first laps, up to where the position clock settles, when the whole field's positions are out at the line together.

    In 2025_10 it runs seconds late at first and then comes right. Speed and lap times agree all along, so those are used there.
    Crossings in the pit lane (up to 100 m off by nature) do not count, nor does a fault that starts later in the race.
    """
    by: dict[int, list[float]] = {}
    for d, q in work.items():
        if q[2] is not None and len(q[3]):
            for lap, t, e in zip(q[1].lap, q[1].t, np.interp(q[1].t, q[3], q[2].r) * length):
                if lap < 1 or any(a - 2 <= t <= b + 2 for _, a, b in (pits or {}).get(d, [])):
                    continue
                by.setdefault(int(lap), []).append(float(e))
    out = []
    while (v := by.get(len(out) + 1, [])) and len(v) >= 10 and abs(np.median(v)) > limit and np.mean(np.abs(v) > limit * 0.6) > 0.5:
        out.append(len(out) + 1)
    return out


def grid_places(work: dict, slots: dict, length: float, near: float = 40.0, rest: dict | None = None) -> dict[str, float]:
    """Progress of each car at lights out: its painted grid slot (8 m apart), whose place comes from the whole field's fixes.

    A car well off the racing line, or far from its slot, starts from the pit lane and keeps its own fix. rest gives the
    fixes (s, offset) when the position clock is late and what it shows at lights out is not where the cars were.
    """
    s, off, stale = {}, {}, set()
    for d, q in work.items():
        if rest and rest.get(d):
            s[d], off[d] = rest[d]
            continue
        fit = q[2]
        t = q[3]  # race time of each fix; fit.pt is session time
        m = (t > -3) & (t < 0.2) if fit is not None else np.zeros(0, bool)
        if m.any():
            s[d], off[d] = float(np.median(fit.u[m])) * length, float(np.median(fit.d[m]))
            s[d] -= length * round(s[d] / length)  # the grid is always next to s = 0
            after = (t > 3) & (t < 6)
            if after.any() and np.ptp(fit.u[m | after]) * length < 1:
                stale.add(d)  # still 'parked' well after the start: a reading from the roll to the grid that never refreshed
    ds = list(s)
    pole = grid_from_field(np.array([slots.get(d, 0) or 0 for d in ds], float), np.array([s[d] for d in ds]))
    out = {d: s[d] / length for d in ds}
    if pole is not None:
        for d in ds:
            e = s[d] - (pole - 8 * ((slots.get(d, 0) or 0) - 1))
            if slots.get(d, 0) and slots[d] > 0 and abs(e) < (100 if d in stale else near) and abs(off[d]) < 6:
                out[d] -= e / length
    return out


def grid_from_field(slots: np.ndarray, s: np.ndarray) -> float | None:
    """s of grid slot 1 when no other race can give it: each car's own estimate, moved up 8 m per slot, then the median."""
    ok = (slots > 0) & np.isfinite(s)
    return float(np.median(s[ok] + 8 * (slots[ok] - 1))) if ok.sum() >= 8 else None


def drawn_place(line, t: np.ndarray, s: np.ndarray, pm: np.ndarray, fit: Fit, x: np.ndarray, y: np.ndarray, inpit: np.ndarray, gap: np.ndarray, pit_path=None) -> np.ndarray:
    """x, y at track distance s. The recorded path is used off the line and in the pit lane, but only where it agrees with s.

    Where the feed froze, lagged or spiked, the car keeps its sideways offset and moves with s instead.
    """
    near_pit = maximum_filter1d(inpit.astype(np.uint8), 20 * HZ + 1) > 0
    off = np.interp(t, pm, median_filter(fit.d, 9))
    off = np.where((np.abs(off) < 40) | near_pit, off, 0)
    raw = np.c_[np.interp(t, pm, x), np.interp(t, pm, y)]
    centre, normal = line.at(s)[:, :2], line.normal_at(s)
    hop = np.hypot(*np.diff(raw, axis=0).T) > 110 / HZ  # faster than any car: the feed jumped
    steady = ~(np.r_[hop, False] | np.r_[False, hop]) & (gap < 1.6)
    along = np.abs(np.interp(t, pm, fit.u) * line.length - s)
    agree = steady & (along < 12) & (np.abs(off) < 80)
    off = gaussian_filter1d(np.where(agree | near_pit, off, np.clip(off, -8, 8)), 1.5)
    path = centre + normal * off[:, None]
    if pit_path is not None:
        q, on = pit_path
        on = on * gaussian_filter1d(near_pit.astype(float), 4)[:, None]
        path = path * (1 - on) + q * on
    agree |= steady & (np.hypot(*(raw - path).T) < 12)
    use = agree & ((np.abs(off) > 2.0) | inpit)
    w = gaussian_filter1d(use.astype(float), 2)
    # reaches zero before the first sample that disagrees
    k = np.arange(len(t))
    bad = np.flatnonzero(~agree)
    if len(bad):
        j = np.clip(np.searchsorted(bad, k), 1, max(len(bad) - 1, 1)) if len(bad) > 1 else np.zeros(len(k), int)
        near = np.minimum(np.abs(k - bad[j]), np.abs(k - bad[np.maximum(j - 1, 0)]))
        w = np.minimum(w, np.clip(near / 6, 0, 1))
    w = w[:, None]
    away = path * (1 - w) + raw * w - centre
    for _ in range(3):  # a sideways step no car could make is spread over about two seconds
        hop = np.hypot(*np.diff(away + centre, axis=0).T) - np.diff(s) > 12
        if not hop.any():
            break
        soft = np.clip(gaussian_filter1d(maximum_filter1d(np.r_[hop, False].astype(float), 13), 2), 0, 1)[:, None]
        away = away * (1 - soft) + gaussian_filter1d(away, 4, axis=0) * soft
    return centre + away


def pit_places(geo: Geometry, t: np.ndarray, to_draw: dict) -> tuple[np.ndarray, np.ndarray]:
    """(track distance, metres along the pit lane): where cars at each progress really were, the median of the race's own stops."""
    arc = np.r_[0, np.cumsum(np.hypot(*np.diff(geo.pit[:, :2], axis=0).T))]
    ps = even_pit_s(geo.pit, geo.pit_s)
    S, A = [], []
    stops = 0
    for u, _, _, gap, pits, fixes in to_draw.values():
        if fixes is None:
            continue
        pm, _, x, y = fixes
        for _, x0, x1 in pits:
            if not 8 < x1 - x0 < 70:
                continue
            m = (t > x0 - 8) & (t < x1 + 8) & (gap < 1.0)
            sp = (u[m] - np.round(np.interp(x0 + 2, t, u))) * geo.line.length
            away = np.hypot(np.interp(t[m], pm, x)[:, None] - geo.pit[None, :, 0], np.interp(t[m], pm, y)[:, None] - geo.pit[None, :, 1])
            near = away.argmin(1)
            ok = (away.min(1) < 6) & (near > 0) & (near < len(arc) - 1)
            S.append(sp[ok])
            A.append(arc[near[ok]])
            stops += 1
    if stops < 5:
        return ps, arc
    s, a = np.concatenate(S), np.concatenate(A)
    g = np.arange(ps[0], ps[-1], 10.0)
    med = np.array([np.median(a[m]) if (m := np.abs(s - v) < 8).sum() >= 8 else np.nan for v in g])
    ok = np.isfinite(med)
    if ok.sum() < 10:
        return ps, arc
    med = np.maximum.accumulate(gaussian_filter1d(np.interp(g, np.r_[ps[0], g[ok], ps[-1]], np.r_[0, med[ok], arc[-1]]), 1.0))
    g, med = np.r_[g, ps[-1]], np.r_[med, arc[-1]]
    return g, gentle(g, med)


def gentle(s: np.ndarray, a: np.ndarray, most: float = 1.7) -> np.ndarray:
    """The rising curve a(s) with no part steeper than `most`: halfway between the closest such curves below and above it."""
    d = most * (s[:, None] - s[None])
    below = np.where(d >= 0, a[None] + d, np.inf).min(1)
    above = np.where(d <= 0, a[None] + d, -np.inf).max(1)
    return (below + above) / 2


def pit_line(geo: Geometry, t: np.ndarray, u: np.ndarray, pits: list, lane: tuple[np.ndarray, np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    """The pit-lane path at each car's progress, and how far (0 to 1) the car is on it, easing on and off the track."""
    arc = np.r_[0, np.cumsum(np.hypot(*np.diff(geo.pit[:, :2], axis=0).T))]
    ps, along = lane
    q, w = np.zeros((len(t), 2)), np.zeros((len(t), 1))
    for _, x0, x1 in pits:
        m = (t >= x0 - 30) & (t <= min(x1, t[-1]) + 30) & np.isfinite(u)
        if not m.any():
            continue
        k = np.round(np.interp((x0 + 2 if np.isfinite(x1) else x0), t, u))
        sp = (u[m] - k) * geo.line.length
        ease = np.clip(np.minimum(sp - ps[0], ps[-1] - sp) / 60, 0, 1)[:, None]
        at = np.interp(sp, ps, along)
        q[m] = np.where(ease > 0, np.stack([np.interp(at, arc, geo.pit[:, i]) for i in (0, 1)], 1), q[m])
        w[m] = np.maximum(w[m], ease)
    return q, w


def even_pit_s(pit: np.ndarray, pit_s: np.ndarray) -> np.ndarray:
    """Track distance of each pit-lane point, with no stretch where metres of pit lane pass in no track distance (or the reverse)."""
    arc = np.r_[0, np.cumsum(np.hypot(*np.diff(pit[:, :2], axis=0).T))]
    rate = np.diff(pit_s) / np.maximum(np.diff(arc), 1e-6)
    whole = (pit_s[-1] - pit_s[0]) / arc[-1]
    step = np.clip(rate, 0.6 * whole, 1.6 * whole) * np.diff(arc)
    out = np.r_[0, np.cumsum(step)]
    return pit_s[0] + out * (pit_s[-1] - pit_s[0]) / out[-1]


def build_field(r: Race, geo: Geometry, c: Clock, reds: list[tuple[float, float]]) -> Field:
    line, length, old = geo.line, geo.line.length, r.season <= OLD_FEED
    good = {d: ~bad_position_mask(ch) for d, ch in r.ch.items()}
    if geo.borrowed:
        good = {d: np.zeros(len(ch.pt), bool) for d, ch in r.ch.items()}
    late, iqr = (0.0, None) if old else measure_car_late(r, geo, c, good)
    if abs(late) > 0.5:
        late = 0.0
    laps = {d: g for d, g in r.laps.groupby("Driver")}
    old_late = measure_old_lates(r, laps, c) if old else {}
    ends = [g.t1.max() for g in laps.values() if g.t1.notna().any()]
    first = min((ch.ct[0] for ch in r.ch.values() if len(ch.ct)), default=c.t0)
    t_start = -min(T_BEFORE, max(0.0, np.floor(c.t0 - first - 0.5)))
    t_end = float(np.ceil(max(ends) + T_AFTER))
    t = t_start + np.arange(int(round((t_end - t_start) * HZ)) + 1) / HZ

    # a normal lap in each driver's own speed units
    lap_dist = {}
    prep = {}
    for d, g in laps.items():
        ch = r.ch.get(d)
        if ch is None or len(ch.ct) < 50:
            continue
        ct = ch.ct - c.t0 - late - old_late.get(d, 0.0)
        D = speed_integral(ch)
        a = anchors(g)
        da = np.interp(a.t, ct, D)
        prep[d] = (g, ch, ct, D, a, da)
        q = np.diff(da)[np.diff(a.lap) == 1]
        q = q[np.abs(q / length - 1) < 0.05]
        if len(q) >= 3:
            lap_dist[d] = float(np.median(q))
    typical = float(np.median(list(lap_dist.values()))) if lap_dist else length

    grid = dict(zip(r.results.Abbreviation, r.results.GridPosition))
    grid0 = geo.grid0
    if old and grid0 is None:
        have = [d for d, q in prep.items() if len(q[4].t) and q[4].lap[0] == 1]
        # distance from the grid to the first crossing, by speed; wheelspin on a wet track makes single cars wrong by 40 m
        est = [(1 - (prep[d][5][0] - np.interp(0.0, prep[d][2], prep[d][3])) / lap_dist.get(d, typical)) * length for d in have]
        grid0 = grid_from_field(np.array([grid.get(d, 0) or 0 for d in have], float), np.array(est))
    work = {}
    dropped = rejected = 0
    for d, (g, ch, ct, D, a, da) in prep.items():
        pt = ch.pt - c.t0
        m = good[d] & (pt > t_start - 3) & (pt < t_end + 3)
        slot = None
        if old and grid0 is not None and grid.get(d, 0) and grid[d] > 0:
            slot = (grid0 - 8 * (grid[d] - 1)) / length
        u0 = None
        mute = len(a.t) > 0 and a.lap[0] == 1 and da[0] - np.interp(0.0, ct, D) < 0.6 * length  # no speed on lap 1
        if len(a.t) == 0 or slot is not None or mute:
            i = int(np.searchsorted(pt, -1.0))
            if slot is not None:
                u0 = slot
            elif 0 < i < len(pt) and good[d][i]:
                from .track import project

                s, _ = project(line, ch.x[i : i + 1], ch.y[i : i + 1], [50.0], half=700)
                u0 = float(s[0]) / length
        if u0 is not None:
            a = Anchors(np.r_[u0, a.lap], np.r_[0.0, a.t])
            da = np.interp(a.t, ct, D)
        if len(a.t) == 0:
            continue
        ld = lap_dist.get(d, typical)
        w = wrong_anchors(da, a.lap, ld)
        pit_laps = {lap for lap, _, _ in pit_windows(g, c)}
        w &= ~np.isin(a.lap, list(pit_laps))  # the way through the pit lane is shorter before the line and longer after, or the reverse
        if w.any():
            a, da = Anchors(a.lap[~w], a.t[~w]), da[~w]
            dropped += int(w.sum())
        pred = lambda q, ct=ct, D=D, a=a, da=da, ld=ld: predict(q, np.interp(q, ct, D), a, da, ld)  # noqa: E731
        fit = fit_positions(line, ch, m, pred(pt[m])) if m.sum() > 20 else None
        if fit is not None:
            # 40 m from the line and not near the pit lane is a feed error, not a car
            near_pit = np.zeros(m.sum(), bool)
            for _, x0, x1 in pit_windows(g, c):
                near_pit |= (pt[m] > x0 - 10) & (pt[m] < x1 + 10)
            wild = (np.abs(fit.d) > 40) & ~near_pit & (pt[m] > 0)
            if wild.any():
                m = m.copy()
                m[np.flatnonzero(m)[wild]] = False
                fit = Fit(fit.pt[~wild], fit.u[~wild], fit.d[~wild], fit.r[~wild])
        dead_at = dead_spans(a, da, length) if d in lap_dist or len(a.t) > 3 else []
        work[d] = [pred, a, fit, pt[m], np.flatnonzero(m), dead_at]

    late_laps = [] if old else shared_faults(work, length, {d: pit_windows(laps[d], c) for d in work})
    if late_laps:
        for q in work.values():
            a, fit, pm = q[1], q[2], q[3]
            if fit is None:
                continue
            drop = np.zeros(len(pm), bool)
            for k in np.flatnonzero(np.isin(a.lap, late_laps)):
                drop |= (pm > (a.t[k - 1] if k else -1e9)) & (pm <= (a.t[k + 1] if k + 1 < len(a.t) else 1e9))
            q[2], q[3], q[4] = Fit(fit.pt[~drop], fit.u[~drop], fit.d[~drop], fit.r[~drop]), pm[~drop], q[4][~drop]

    warp = None
    if old:
        fits = []
        for d, (pred, a, fit, pm, _, _) in work.items():
            if fit is None:
                continue
            wins = pit_windows(laps[d], c)
            ok = (pm > a.t[1] if len(a.t) > 1 else pm > 1e9) & (pm < a.t[-1])
            for _, x0, x1 in wins:
                ok &= (pm < x0 - 20) | (pm > x1 + 20)
            fits.append((fit.u[ok] - fit.r[ok], fit.r[ok]))
        if fits and sum(len(a) for a, _ in fits) > 2000:
            warp = warp_table(fits)

    rest = {d: resting_place(r.ch[d], line, c.t0) for d in work} if 1 in late_laps else {}
    at_start = grid_places(work, grid, length, rest=rest) if c.standing and not old else {}
    sound = [d for d in work if not work[d][5] and len(work[d][1].t) > 3]
    shapes = {}
    cars = {}
    to_draw = {}
    status = dict(zip(r.results.Abbreviation, r.results.Status.astype(str)))
    for d in r.results.Abbreviation:
        if d not in laps:
            continue
        nan = np.full(len(t), np.nan)
        if d not in work:
            cars[d] = Car(d, nan, nan.copy(), nan.copy(), np.zeros(len(t), np.uint8), 0.0, np.empty(0), np.empty(0),
                          sample_channels(Channel(*[np.empty(0)] * 5), np.empty(0), t, r.season, np.zeros(len(t), bool)))
            continue
        pred, a, fit, pm, keep_xy, dead_at = work[d]
        g, ch, ct, D, _, _ = prep[d]
        base = pred(t)
        silent = np.zeros(len(t), bool)
        for x0, x1 in dead_at:
            k0, k1 = a.lap[a.t == x0][0], a.lap[a.t == x1][0]
            for o in sound:
                if o not in shapes:
                    shapes[o] = work[o][0](t)
            got = borrow_shape(t, x0, x1, k0, k1, [work[o][1] for o in sound], [shapes[o] for o in sound])
            m = (t >= x0) & (t <= x1)
            base[m] = got if got is not None else k0 + (t[m] - x0) / (x1 - x0) * (k1 - k0)
            silent |= m
        if dead_at and fit is not None:
            # with a wrong prediction the projection near it is meaningless there
            q = np.interp(pm, t, silent.astype(float)) > 0
            fit = Fit(fit.pt[~q], fit.u[~q], fit.d[~q], fit.r[~q]) if (~q).sum() > 200 else None
            pm, keep_xy = pm[~q], keep_xy[~q]
        pits = pit_windows(g, c)
        flags = np.zeros(len(t), np.uint8)
        for _, x0, x1 in pits:
            flags[(t >= x0) & (t <= x1)] |= PIT
        u = base.copy()
        off = np.zeros(len(t))
        gap = np.full(len(t), np.inf)
        err = np.zeros(len(a.t))
        visit = [next(((x0, x1) for _, x0, x1 in pits if x0 - 2 <= q <= x1 + 2), None) for q in a.t]
        on_road = np.array([w is None for w in visit], bool)
        raw_err, steady = np.zeros(0), 0.0
        for again in (True, False):
            if fit is None:
                break
            if old:
                # the 2018-19 feed misplaces cars along the track (more so behind the safety car); speed pinned to the lap times
                # is within about 4 m (median) and 20 m (p99) of the good feed on 2020-25 races, so that alone is used
                off = np.interp(t, pm, fit.d)
                break
            res = smooth_residual(pm, without_stalls(pm, fit.r * length) / length, 0.8)
            u = base + np.interp(t, pm, res)
            off = np.interp(t, pm, fit.d)
            err = np.interp(a.t, t, u) - a.lap
            if again:
                # a few cars are the same distance out all race (175 m for one in 2023); that is removed, not a fault of single laps
                steady = float(np.median(err[on_road])) if on_road.sum() >= 5 else 0.0
                raw_err = (err[on_road] - steady) * length
            big = np.flatnonzero(np.abs(err - steady) * length > np.where(on_road, PREDICT_MAX, 250.0))
            if not again or len(big) == 0:
                break
            # the positions are wrong here (the timing line is not): drop them for the laps on both sides and rely on speed
            drop = np.zeros(len(pm), bool)
            for k in big:
                drop |= (pm >= (a.t[k - 1] if k else -1e9)) & (pm <= (a.t[k + 1] if k + 1 < len(a.t) else 1e9))
            drop &= pm > 1.0  # the grid is known on its own
            rejected += len(big)
            if (~drop).sum() < 200:
                fit, u, off = None, base.copy(), np.zeros(len(t))
                err = np.zeros(len(a.t))
                break
            fit = Fit(fit.pt[~drop], fit.u[~drop], fit.d[~drop], fit.r[~drop])
            keep_xy = keep_xy[~drop]
            pm = pm[~drop]
        if fit is not None:
            j = np.clip(np.searchsorted(pm, t), 1, len(pm) - 1)
            gap = np.where((t >= pm[0]) & (t <= pm[-1]), pm[j] - pm[j - 1], np.inf)
        i0 = int(round(-t_start * HZ))
        line_at = a.t > 0 if d in at_start else np.ones(len(a.t), bool)  # the slot replaces any anchor at the start itself
        u = u - spread_errors(t, a.t[line_at], err[line_at], [w for w, k in zip(visit, line_at) if k], u[i0] - at_start[d] if d in at_start else None)
        rough = (flags & INTERP) > 0
        if fit is not None and not old:
            room = TOP_SPEED * KMH - np.gradient(base * length, 1 / HZ)
            want = (u - base) * length
            unsure = silent | (gap > 1.5)
            got = limit_correction(want, np.clip(room, 1.0, np.where(unsure, 20.0, CATCH_UP)), 1 / HZ, (a.t[line_at] - t[0]) * HZ, i0 if d in at_start else None)
            u = base + got / length
            stalled = np.interp(t, pm, np.abs(without_stalls(pm, fit.r * length) - fit.r * length)) > 5
            flags[(np.abs(got - want) > 5) | stalled] |= INTERP
        flags[gap > 1.5] |= INTERP
        if geo.borrowed:
            flags |= INTERP
        v = np.interp(t, ct, ch.car["speed"], left=np.nan, right=np.nan)
        flags[(v < 1) & ~silent] |= STOPPED
        flags[silent] |= INTERP
        rough |= silent

        if d in at_start:  # on the way to the grid no car is ever past its own slot; an error there must not outlast the start
            u[:i0] = np.minimum(u[:i0], u[i0])
        u = np.maximum.accumulate(np.where(np.isfinite(u), u, -np.inf))
        inpit = (flags & PIT) > 0
        fixes = None if fit is None or old else (pm, fit, ch.x[keep_xy], ch.y[keep_xy])
        to_draw[d] = (u.copy(), off, inpit, gap, pits, fixes)

        # away from both sources for long: missing, not guessed
        j = np.clip(np.searchsorted(ct, t), 1, len(ct) - 1)
        cgap = np.where((t >= ct[0]) & (t <= ct[-1]), ct[j] - ct[j - 1], np.inf)
        lost = (gap > MAX_GAP) & (cgap > MAX_GAP)

        st = status.get(d, "")
        done = st == "Finished" or st.startswith("+") or st == "Lapped"
        last = a.t[-1]
        ret = None
        if not done or g.t1.isna().iloc[-1]:
            ret = retirement(ch, ct, last, t_end, pits, reds)
            # disqualified after the race: the car ran to the flag like the others
            if (done or st == "Disqualified") and ret > t_end - 60:
                ret = None
        u[lost] = np.nan
        dead = np.zeros(len(t), bool)
        if ret is not None:
            dead = t > ret + KEEP_RETIRED
        u[dead] = np.nan
        x, y = np.zeros(len(t)), np.zeros(len(t))  # placed below, once every stop is known
        x[lost | dead], y[lost | dead] = np.nan, np.nan
        flags[dead | lost] = 0
        o = np.empty(0)
        if fit is not None:
            run = np.interp(pm, t, ((flags & PIT) == 0).astype(float)) > 0.99
            o = fit.d[run & (pm < (ret if ret is not None else last)) & (pm > 0)]
        cars[d] = Car(d, u, x, y, flags, ret, raw_err, o, sample_channels(ch, ct, t, r.season, dead | silent), True, rough, steady * length)
    # x, y: always the place that goes with progress, so the dot never moves unless the car does
    lane = pit_places(geo, t, to_draw) if geo.pit is not None else None
    for d, (u, off, inpit, gap, pits, fixes) in to_draw.items():
        s = np.where(np.isfinite(u), u, 0) * length
        pit_path = pit_line(geo, t, u, pits, lane) if lane is not None else None
        if fixes is not None:
            xy = drawn_place(line, t, s, *fixes, inpit, gap, pit_path)
        else:
            xy = line.at(s)[:, :2] + line.normal_at(s) * np.where(np.abs(off) < 8, off, 0)[:, None]
            if pit_path is not None:
                q, w = pit_path
                xy = xy * (1 - w) + q * w
        cars[d].x += xy[:, 0]
        cars[d].y += xy[:, 1]
    return Field(t, t_start, t_end, cars, late, iqr, float(np.abs(warp).max() * length) if warp is not None else 0.0, dropped, sum(len(q[5]) for q in work.values()),
                 old_late, late_laps, rejected)
