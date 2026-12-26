"""Moments and journeys, worked out from the data alone. Text says what the data shows and nothing about what comes later."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np

HOLD = 5.0  # seconds a new order must last on each side of a pass
MARGIN = 10.0  # metres; along-track places are good to about 5 m per car
MAX_KEY = 24  # moments at importance >= 3
TYRE = {"SOFT": "softs", "MEDIUM": "mediums", "HARD": "hards", "INTERMEDIATE": "intermediates", "WET": "full wets",
        "HYPERSOFT": "hypersofts", "ULTRASOFT": "ultrasofts", "SUPERSOFT": "supersofts"}


@dataclass
class World:
    """What the story needs. Rows of U are drivers in `codes` order; laps, pits and status are the exported rows."""

    codes: list[str]
    name: dict[str, str]
    grid: dict[str, int | None]
    finish: dict[str, int | None]
    reason: dict[str, str]
    retired: dict[str, float | None]
    t: np.ndarray
    U: np.ndarray
    speed: np.ndarray  # km/h, NaN = missing
    drs_open: np.ndarray
    length: float
    corners: list[dict]
    laps: list[dict]
    pits: list[dict]
    status: list[dict]
    weather: list[dict]
    total_laps: int
    standing: bool
    restarts: list[float]
    guess: np.ndarray  # True where a position was worked out over a gap
    line: dict = field(default_factory=dict)  # (code, lap) -> lap row
    pit_mask: np.ndarray | None = None
    from_pits: bool = False  # the field left the pit lane at t = 0 instead of a grid

    def __post_init__(self):
        self.line = {(q["d"], q["lap"]): q for q in self.laps}
        self.row = {c: i for i, c in enumerate(self.codes)}
        self.pit_mask = np.zeros(self.U.shape, bool)
        for p in self.pits:
            out = p["tOut"] if p["tOut"] is not None else self.t[-1]
            self.pit_mask[self.row[p["d"]]] |= (self.t >= p["tIn"] - 4) & (self.t <= out + 4)
        self.end = {c: max((q["tEnd"] for q in self.laps if q["d"] == c and q["tEnd"] is not None), default=0.0) for c in self.codes}
        self.relaunch = [x for r in self.restarts if (x := self.standing_after(r)) is not None]
        self.neutral = np.zeros(len(self.t), bool)
        for x in self.relaunch:  # the first seconds after a standing restart are as crowded as lap 1
            self.neutral |= (self.t >= x - 30) & (self.t <= x + 20)
        for s in self.status:
            if s["status"] in ("sc", "vsc", "red"):
                self.neutral |= (self.t >= s["t0"]) & (self.t <= s["t1"] + 1)

    def standing_after(self, r: float, within: float = 420.0) -> float | None:
        """Launch time of a standing restart: most of the field at rest on the track together, then moving."""
        m = (self.t > r + 40) & (self.t < r + within)
        still = np.where(self.pit_mask | ~np.isfinite(self.U), False, self.speed < 2)[:, m].sum(0)
        cars = np.isfinite(self.U[:, m]).sum(0)
        on = np.flatnonzero(still >= np.maximum(0.7 * cars, 5))
        return float(self.t[m][on[-1]]) if len(on) > 3 / (self.t[1] - self.t[0]) else None

    def i(self, t: float) -> int:
        return int(np.clip(round((t - self.t[0]) / (self.t[1] - self.t[0])), 0, len(self.t) - 1))

    def order(self, t: float) -> list[str]:
        u = self.U[:, self.i(t)]
        alive = [c for c in self.codes if np.isfinite(u[self.row[c]]) and (self.retired[c] is None or t < self.retired[c])]
        return sorted(alive, key=lambda c: -u[self.row[c]])

    def stopped(self, t: float) -> bool:
        """Red flag, or the cars are only just leaving the pit lane: the order on the ground means nothing."""
        return any(q["status"] == "red" and q["t0"] + 30 <= t <= q["t1"] for q in self.status) or any(-5 <= t - x < 60 for x in self.restarts)

    def pos(self, c: str, t: float) -> int | None:
        o = self.order(t)
        return o.index(c) + 1 if c in o else None

    def lap(self, c: str, t: float) -> int:
        u = self.U[self.row[c], self.i(t)]
        return int(np.clip(np.floor(u) + 1, 1, self.total_laps)) if np.isfinite(u) else 1

    def gap(self, back: str, front: str, t: float) -> float | None:
        """Seconds since `front` passed the place where `back` is now."""
        k = self.i(t)
        u = self.U[self.row[back], k]
        f = self.U[self.row[front], : k + 1]
        ok = np.isfinite(f)
        if not np.isfinite(u) or not ok.any() or np.nanmax(f[ok]) < u:
            return None
        j = int(np.argmax(np.where(ok, f, -np.inf) >= u))
        if j == 0:
            return None
        w = (u - f[j - 1]) / max(f[j] - f[j - 1], 1e-9)
        return float(self.t[k] - (self.t[j - 1] + w * (self.t[j] - self.t[j - 1])))

    def place(self, s: float) -> str:
        """'near Turn 4', 'after Turn 4' or 'on the way to Turn 5'."""
        if not self.corners:
            return ""
        best = min(self.corners, key=lambda c: abs((s - c["s"] + self.length / 2) % self.length - self.length / 2))
        d = abs((s - best["s"] + self.length / 2) % self.length - self.length / 2)
        if d <= 130:
            return f"near Turn {best['number']}"
        nxt = min(self.corners, key=lambda c: (c["s"] - s) % self.length)
        prev = min(self.corners, key=lambda c: (s - c["s"]) % self.length)
        if (s - prev["s"]) % self.length < 0.6 * ((nxt["s"] - s) % self.length):
            return f"after Turn {prev['number']}"
        return f"on the way to Turn {nxt['number']}"

    def tyre(self, c: str, lap: int) -> tuple[str | None, int | None]:
        q = self.line.get((c, lap))
        return (TYRE.get(q["compound"]), q["tyreAge"]) if q else (None, None)


def laps_old(n: int | None) -> str:
    return "" if n is None else f"{n} lap{'' if n == 1 else 's'} old"


def lap_clock(s: float) -> str:
    m, x = divmod(s, 60)
    return f"{int(m)}:{x:06.3f}"


def flips(diff: np.ndarray, hz: float, hold: float = HOLD, margin: float = MARGIN) -> list[int]:
    """Samples where diff (metres a is ahead of b) goes from clearly behind to clearly ahead and stays there.

    'Clearly' = beyond the margin for `hold` seconds. A wobble across zero inside the margin is not a pass.
    """
    n = max(1, int(round(hold * hz)))
    state = np.zeros(len(diff), int)
    state[diff > margin] = 1
    state[diff < -margin] = -1
    state[~np.isfinite(diff)] = 0
    out = []
    # runs of one state lasting at least n samples
    edges = np.flatnonzero(np.r_[True, np.diff(state) != 0, True])
    runs = [(state[a], a, b) for a, b in zip(edges[:-1], edges[1:]) if state[a] != 0 and b - a >= n]
    for (s0, _, b0), (s1, a1, _) in zip(runs[:-1], runs[1:]):
        if s0 == -1 and s1 == 1 and np.isfinite(diff[b0 - 1 : a1 + 1]).all():
            seg = diff[b0 - 1 : a1 + 1]
            out.append(b0 - 1 + int(np.flatnonzero(seg > 0)[0]))
    return out


def find_passes(w: World) -> list[dict]:
    hz = 1 / (w.t[1] - w.t[0])
    lap1 = min((q["tEnd"] for q in w.laps if q["lap"] == 1 and q["tEnd"] is not None), default=90)
    out = []
    n = len(w.codes)
    for a in range(n):
        for b in range(n):
            if a == b:
                continue
            d = (w.U[a] - w.U[b]) * w.length
            for k in flips(d, hz):
                t = float(w.t[k])
                ca, cb = w.codes[a], w.codes[b]
                if t < lap1 or t > min(w.end[ca] or 1e9, w.end[cb] or 1e9) or w.neutral[k]:
                    continue
                lo, hi = max(k - int(3 * hz), 0), k + int(3 * hz)
                if w.pit_mask[a, lo:hi].any() or w.pit_mask[b, lo:hi].any():
                    continue
                if w.guess[a, lo:hi].any() or w.guess[b, lo:hi].any():
                    continue
                if not (np.isfinite(w.speed[a, lo:hi]).any() and np.isfinite(w.speed[b, lo:hi]).any()):
                    continue
                va, vb = np.nanmean(w.speed[a, lo:hi]), np.nanmean(w.speed[b, lo:hi])
                if not (va > 60 and vb > 0.75 * va):  # the other car was slow, spinning or stopped
                    continue
                if w.retired[cb] is not None and w.retired[cb] - t < 20:
                    continue
                # the next time both cross the line, the order must agree, unless one pits first
                lap = w.lap(ca, t)
                qa, qb = w.line.get((ca, lap)), w.line.get((cb, lap))
                official = None
                if qa and qb and qa["tEnd"] is not None and qb["tEnd"] is not None:
                    official = qa["tEnd"] < qb["tEnd"]
                out.append(dict(t=t, k=k, a=ca, b=cb, pos=w.pos(ca, t + 1.0), lap=lap, s=float(np.mod(w.U[a, k], 1) * w.length),
                                official=official, drs=bool(w.drs_open[a, max(0, k - int(4 * hz)) : k + 1].any())))
    return sorted(out, key=lambda p: p["t"])


def find_battles(w: World, gap: float = 1.0, laps: int = 4) -> list[dict]:
    """Two cars next to each other in the order, within `gap` seconds at the line, for at least `laps` laps in a row."""
    near: dict[tuple, list] = defaultdict(list)
    for lap in range(2, w.total_laps + 1):
        rows = sorted((q for c in w.codes if (q := w.line.get((c, lap))) and q["tEnd"] is not None), key=lambda q: q["tEnd"])
        for p, q in zip(rows[:-1], rows[1:]):
            g = q["tEnd"] - p["tEnd"]
            busy = any(x["pitIn"] or x["pitOut"] for x in (p, q)) or w.neutral[w.i(q["tEnd"])] or w.neutral[w.i(q["tStart"])]
            if g < gap and not busy:
                near[tuple(sorted((p["d"], q["d"])))].append((lap, g, p["d"], q["d"], q["tEnd"]))
    out = []
    for pair, hits in near.items():
        run = [hits[0]]
        for h in hits[1:] + [None]:
            if h is not None and h[0] - run[-1][0] <= 2:
                run.append(h)
                continue
            if len(run) >= laps:
                out.append(dict(pair=pair, lap0=run[0][0], lap1=run[-1][0], n=len(run), t0=run[0][4], t1=run[-1][4],
                                front=run[0][2], back=run[0][3], gap=run[0][1], pos=w.pos(run[0][2], run[0][4] + 0.5) or 20, hits=run))
            if h is not None:
                run = [h]
    return sorted(out, key=lambda b: b["t0"])


def find_undercuts(w: World) -> list[dict]:
    """Two cars running together; the one behind stops first and is ahead once both have stopped."""
    by = defaultdict(list)
    for p in w.pits:
        if p["tOut"] is not None and p["laneS"] < 90 and not w.neutral[w.i(p["tIn"])]:
            by[p["d"]].append(p)
    out = []
    for a in by:
        for b in by:
            if a == b:
                continue
            for pa in by[a]:
                nxt = [p for p in by[b] if 0 < p["lap"] - pa["lap"] <= 5]
                if not nxt:
                    continue
                pb = nxt[0]
                if any(pa["lap"] < p["lap"] <= pb["lap"] for p in by[a]):
                    continue
                g = w.gap(a, b, pa["tIn"] - 5)
                if g is None or g > 4 or pb["tOut"] + 12 > w.t[-1]:
                    continue
                ua, ub = w.U[w.row[a], w.i(pb["tOut"] + 10)], w.U[w.row[b], w.i(pb["tOut"] + 10)]
                if np.isfinite(ua) and np.isfinite(ub) and 0 < ua - ub < 0.5:
                    out.append(dict(a=a, b=b, t=pb["tOut"], ta=pa["tIn"], pa=pa, pb=pb, gap=g, pos=w.pos(a, pb["tOut"] + 10) or 20, lap=pb["lap"] + 1))
    # keep the closest pair for each late stop
    best: dict[tuple, dict] = {}
    for u in out:
        k = (u["b"], u["pb"]["lap"])
        if k not in best or u["gap"] < best[k]["gap"]:
            best[k] = u
    return sorted(best.values(), key=lambda u: u["t"])


def rank_score(pos: int | None) -> float:
    p = pos or 20
    return {1: 4.6, 2: 3.9, 3: 3.7}.get(p, 3.0 if p <= 6 else 2.4 if p <= 10 else 1.6)


def finish_words(name: str, place: int, line_pos: int | None, gap: str, disqualified: bool) -> tuple[str, str]:
    """A car that reached the flag but did not win. The place on the road and the official one differ after a penalty or a disqualification."""
    after = " Disqualified after the race." if disqualified else f" Classified P{place}." if line_pos and line_pos != place else ""
    if line_pos == 1:
        return f"{name} is first across the line", after.strip()
    if disqualified:
        return f"{name} crosses the line P{line_pos}" if line_pos else f"{name} crosses the line", gap + after
    return f"{name} finishes P{line_pos or place}", gap + after


def build_moments(w: World) -> tuple[list[dict], dict]:
    M: list[dict] = []
    N = w.name

    def add(t, t_end, lap, kind, title, body, drivers, score, s=None, fixed=False):
        M.append(dict(t=float(t), tEnd=float(t_end), lap=lap, kind=kind, title=title, body=body, drivers=drivers,
                      score=score, s=s, fixed=fixed))

    laps1 = sorted((q for q in w.laps if q["lap"] == 1 and q["tEnd"] is not None), key=lambda q: q["tEnd"])
    front = [c for c in w.codes if w.grid.get(c) == 1]
    start = w.standing
    add(0, 30, 1, "start", "Lights out" if start else "The cars leave the pit lane" if w.from_pits else "The race starts",
        ("The race starts from the pit lane. " if w.from_pits and not start else "") + (f"{N[front[0]]} starts first." if front else ""), front, 5, fixed=True)
    if laps1:
        t1 = laps1[0]["tEnd"]
        lead = laps1[0]["d"]
        gains = [(w.grid[q["d"]] - (i + 1), q["d"], i + 1) for i, q in enumerate(laps1) if w.grid.get(q["d"])]
        if gains and max(gains)[0] >= 3 and start:
            g, c, p = max(gains)
            add(w.line[(c, 1)]["tEnd"], w.line[(c, 1)]["tEnd"] + 12, 1, "start", f"{N[c]} is up {g} places on lap 1",
                f"Started P{w.grid[c]}, P{p} at the end of the lap.", [c], 3.4)
        if front and lead != front[0] and start:
            add(t1, t1 + 12, 1, "lead-change", f"{N[lead]} leads at the end of lap 1", f"{N[front[0]]} started first.", [lead, front[0]], 4.5)

    passes = [p for p in find_passes(w) if p["official"] is not False]
    seen: dict[tuple, int] = defaultdict(int)
    for p in passes:
        k = tuple(sorted((p["a"], p["b"])))
        seen[k] += 1
        a, b = N[p["a"]], N[p["b"]]
        where = w.place(p["s"])
        c0, age0 = w.tyre(p["a"], p["lap"])
        c1, age1 = w.tyre(p["b"], p["lap"])
        tail = ""
        if c0 and c1 and age0 is not None and age1 is not None and (c0 != c1 or abs(age0 - age1) >= 8):
            tail = f" {a} is on {c0}, {laps_old(age0)}. {b} is on {c1}, {laps_old(age1)}."
        body = f"{where[0].upper()}{where[1:]}{', with DRS open' if p['drs'] else ''}.{tail}" if where else tail.strip()
        kind = "lead-change" if p["pos"] == 1 else "pass"
        title = f"{a} passes {b} for the lead" if p["pos"] == 1 else f"{a} passes {b} for P{p['pos']}"
        add(p["t"], p["t"] + 12, p["lap"], kind, title, body, [p["a"], p["b"]], rank_score(p["pos"]) - 0.25 * (seen[k] - 1), p["s"])

    # the lead changing hands for any other reason
    lead_now, since = None, 0.0
    pass_t = [p["t"] for p in passes if p["pos"] == 1]
    step = max(1, int(1 / (w.t[1] - w.t[0])))
    t1 = laps1[0]["tEnd"] if laps1 else 90
    stop = max((w.end[c] for c in w.codes if w.finish.get(c) == 1), default=w.t[-1])
    cand = None
    for k in range(w.i(t1 + 1), w.i(stop - 2), step):
        if any(q["status"] == "red" and q["t0"] <= w.t[k] <= q["t1"] for q in w.status) or any(
            -60 < w.t[k] - x < 15 for x in w.relaunch) or any(0 <= w.t[k] - x < 60 for x in w.restarts):
            continue
        o = w.order(w.t[k])
        c = o[0] if o else None
        if c is None:
            continue
        if lead_now is None:
            lead_now = c
        elif c != lead_now:
            if cand is None or cand[0] != c:
                cand = (c, w.t[k])
            elif w.t[k] - cand[1] >= 8:
                old, lead_now, since = lead_now, c, cand[1]
                cand = None
                if any(abs(since - x) < 15 for x in pass_t):
                    continue
                inpit = w.pit_mask[w.row[old], max(0, w.i(since) - 30) : w.i(since) + 30].any()
                gone = w.retired[old] is not None and w.retired[old] < since + 15
                why = f"{N[old]} is in the pits." if inpit else f"{N[old]} has stopped." if gone else f"{N[old]} loses the lead."
                add(since, since + 12, w.lap(lead_now, since), "lead-change", f"{N[lead_now]} takes over the lead", why, [lead_now, old], 3.2 if inpit else 4.4)
        else:
            cand = None

    under = find_undercuts(w)
    for u in under:
        a, b = N[u["a"]], N[u["b"]]
        n = u["pb"]["lap"] - u["pa"]["lap"]
        add(u["t"] + 3, u["t"] + 15, u["lap"], "pit", f"{b} rejoins behind {a}",
            f"{a} was {u['gap']:.1f} s behind and stopped {n} lap{'s' if n > 1 else ''} earlier. {a} is now ahead.", [u["a"], u["b"]], rank_score(u["pos"]) + 0.2)

    first_stop = True
    under_b = {(u["b"], u["pb"]["lap"]) for u in under}
    for p in w.pits:
        if p["tIn"] > stop or w.retired[p["d"]] is not None and w.retired[p["d"]] <= p["tIn"] + 60 and p["tOut"] is None:
            continue
        red = any(s["status"] == "red" and s["t0"] - 5 < (p["tOut"] or 1e9) and s["t1"] > p["tIn"] for s in w.status)
        if red:
            continue
        pos_in = w.pos(p["d"], p["tIn"] - 3)
        _, age = w.tyre(p["d"], p["lap"])
        body = f"{TYRE[p['from']].capitalize()} off after {age} lap{'' if age == 1 else 's'}, {TYRE[p['to']]} on." if p["from"] and p["to"] and age else ""
        sc = 2.0 + (1.5 if pos_in == 1 else 0.9 if pos_in and pos_in <= 3 else 0.0) + (0.9 if first_stop and p["lap"] > 1 else 0)
        if (p["d"], p["lap"]) in under_b:
            sc = min(sc, 2.4)
        first_stop = first_stop and p["lap"] <= 1
        add(p["tIn"], (p["tOut"] or p["tIn"] + 25) + 8, p["lap"], "pit", f"{N[p['d']]} pits from P{pos_in}" if pos_in else f"{N[p['d']]} pits", body, [p["d"]], sc)

    for s0, s1 in zip(w.status, w.status[1:] + [None]):
        lap = w.lap(w.order(max(s0["t0"], 0))[0], max(s0["t0"], 0)) if w.order(max(s0["t0"], 0)) else None
        if s0["t0"] <= 0 or s0["t0"] > stop:
            continue
        if s0["status"] in ("sc", "vsc", "red"):
            title, body, sc = {
                "sc": ("Safety car", "The field slows and closes up. No passing until it comes in.", 4.2),
                "vsc": ("Virtual safety car", "Every car must slow to a set time. Gaps are held.", 3.6),
                "red": ("Red flag", "The race is stopped. The cars go to the pit lane.", 5),
            }[s0["status"]]
            add(s0["t0"], s0["t0"] + 25, lap, "red-flag" if s0["status"] == "red" else "safety-car", title, body, [], sc, fixed=True)
            if s1 is not None and s1["status"] in ("green", "yellow") and s1["t0"] < stop and s0["status"] == "sc":
                add(s1["t0"], s1["t0"] + 30, w.lap(w.order(s1["t0"])[0], s1["t0"]), "safety-car", "Racing again", f"The safety car is in. {N[w.order(s1['t0'])[0]]} leads.", w.order(s1["t0"])[:2], 3.6)
    for t in w.restarts:
        if 0 < t < stop:
            o = w.order(t)
            add(t, t + 40, w.lap(o[0], t) if o else None, "red-flag", "The cars leave the pit lane", "The race is about to resume.", [], 3.5, fixed=True)
    for t in w.relaunch:
        o = w.order(t - 2)
        add(t, t + 30, w.lap(o[0], t) if o else None, "start", "Standing restart", f"{N[o[0]]} starts from the front." if o else "", o[:1], 5, fixed=True)

    for c in w.codes:
        r = w.retired[c]
        if r is None:
            continue
        r = max(r, 1.0)
        k = w.i(r)
        p = w.pos(c, r - 8) if r > 8 else w.grid.get(c)
        u = w.U[w.row[c], k]
        pit = any(q["d"] == c and q["tIn"] - 5 <= r and (q["tOut"] is None or q["tOut"] > r) for q in w.pits)
        where = "in the pits" if pit else w.place(float(np.mod(u, 1) * w.length)) if np.isfinite(u) else ""
        why = w.reason.get(c, "")
        why = f" Listed reason: {why.lower()}." if why and why.lower() not in ("retired", "did not finish", "nan", "withdrew", "did not start") else ""
        spot = f"Stops {where}".strip()
        add(r, r + 9, w.lap(c, r), "retirement", f"{N[c]} is out of the race", f"{spot}, from P{p}.{why}" if p else f"{spot}.{why}",
            [c], 4.4 if p and p <= 3 else 3.6 if p and p <= 10 else 3.05)

    battles = find_battles(w)
    for b in battles:
        add(b["t0"], b["t0"] + 45, b["lap0"], "battle", f"{N[b['back']]} is within a second of {N[b['front']]}",
            f"{b['gap']:.1f} s between them at the line, for P{b['pos']}.", [b["back"], b["front"]], rank_score(b["pos"]) - 0.9 + min(b["n"], 15) * 0.09)

    best = np.inf
    timed = sorted((q for q in w.laps if q["timeS"] and q["tEnd"] is not None and q["lap"] > 1 and not q["deleted"]), key=lambda q: q["tEnd"])
    last = None
    for q in timed:
        if q["timeS"] < best:
            best = q["timeS"]
            if q["lap"] > w.total_laps * 0.25 and w.total_laps > 10:
                add(q["tEnd"], q["tEnd"] + 10, q["lap"], "fastest-lap", f"{N[q['d']]} sets the fastest lap so far", f"{lap_clock(best)} on lap {q['lap']}.", [q["d"]], 1.9)
                last = M[-1]
    if last:
        last["score"] = 3.3

    rain = [q["rain"] for q in w.weather]
    for i in range(1, len(rain)):
        if rain[i] and not any(rain[max(0, i - 40) : i]) and 0 < w.weather[i]["t"] < stop:
            t = w.weather[i]["t"]
            add(t, t + 30, w.lap(w.order(t)[0], t) if w.order(t) else None, "weather", "Rain is reported", "The weather station at the track records rain.", [], 3.3)
    wet = ("INTERMEDIATE", "WET")
    done = {"in": False, "out": False}
    for p in w.pits:
        if p["from"] and p["to"] and p["tOut"] is not None and p["tIn"] < stop:
            k = "in" if p["to"] in wet and p["from"] not in wet else "out" if p["from"] in wet and p["to"] not in wet else None
            if k and not done[k]:
                done[k] = True
                add(p["tIn"], p["tOut"] + 8, p["lap"], "weather", f"{N[p['d']]} is first to switch to {TYRE[p['to']]}", f"{TYRE[p['from']].capitalize()} off after lap {p['lap']}.", [p["d"]], 3.9)

    fin = sorted((c for c in w.codes if w.finish.get(c) and w.retired[c] is None), key=lambda c: w.finish[c])
    for c in fin:
        t = w.end[c]
        if t <= 0:
            continue
        p = w.finish[c]
        q = w.line.get((c, max(l for d, l in w.line if d == c)))
        if p == 1:
            add(t, t + 10, q["lap"], "finish", f"{N[c]} wins", f"Started P{w.grid[c]}." if w.grid.get(c) else "", [c], 5, fixed=True)
        else:
            g = f"{q['gapS']:.1f} s behind the winner at the line." if q["gapS"] is not None and q["lapsDown"] == 0 else f"{q['lapsDown']} lap{'s' if q['lapsDown'] > 1 else ''} down."
            title, body = finish_words(N[c], p, q["pos"], g, w.reason.get(c) == "Disqualified")
            add(t, t + 6, q["lap"], "finish", title, body, [c], 2.3 if p <= 3 else 1.5)

    # a busy pair should not fill the rail
    opt = sorted((m for m in M if not m["fixed"] and m["score"] >= 3), key=lambda m: -m["score"])
    room = MAX_KEY - sum(1 for m in M if m["fixed"])
    per: dict = defaultdict(int)
    for m in opt:
        k = tuple(sorted(m["drivers"][:2])) if m["kind"] in ("pass", "battle", "lead-change") else m["kind"]
        per[k] += 1
        if room <= 0 or per[k] > (3 if isinstance(k, tuple) else 7):
            m["score"] = 2.4
        else:
            room -= 1
    M.sort(key=lambda m: (m["t"], -m["score"]))
    lo = w.t[0]
    for i, m in enumerate(M):
        m["id"] = f"m{i:03d}-{m['kind']}"
        m["t"], m["tEnd"] = round(max(m["t"], lo), 1), round(min(m["tEnd"], w.t[-1]), 1)
        m["importance"] = int(np.clip(round(m["score"]) if m["score"] >= 3 else np.floor(m["score"]), 1, 5))
        m["origin"] = "data"
        if m["s"] is not None:
            m["s"] = round(m["s"], 1)
        m["source"] = "Timing and car data"
    return M, dict(passes=passes, battles=battles, undercuts=under)


def public(m: dict) -> dict:
    return {k: m[k] for k in ("id", "t", "tEnd", "lap", "kind", "title", "body", "drivers", "importance", "origin", "s", "source")}
