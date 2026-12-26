"""Guided routes through a race, from its moments. Titles and hooks are read before the race, so they never say how it ends."""

from __future__ import annotations

from collections import defaultdict

import numpy as np

from .story import World, laps_old

MIN_S, MAX_S = 240, 720


def where_now(w: World, c: str, t: float) -> str:
    """'P4, 1.2 s behind Leclerc. Mediums, 12 laps old.'"""
    o = w.order(t)
    if c not in o:
        return ""
    if w.stopped(t):
        ty, _ = w.tyre(c, w.lap(c, t + 60))
        return f"On {ty}." if ty else ""
    i = o.index(c)
    lead = "Leading"
    if i > 0:
        g = w.gap(c, o[i - 1], t)
        lead = f"P{i + 1}, {g:.1f} s behind {w.name[o[i - 1]]}" if g is not None and g < 60 else f"P{i + 1}"
    elif len(o) > 1:
        g = w.gap(o[1], c, t)
        lead = f"Leading {w.name[o[1]]} by {g:.1f} s" if g is not None and g < 60 else "Leading"
    ty, age = w.tyre(c, w.lap(c, t))
    tail = f" {ty.capitalize()}, {laps_old(age)}." if ty and age is not None else ""
    return f"{lead}.{tail}"


def length(steps: list[dict]) -> float:
    return sum((s["tEnd"] - s["t"]) / s["speed"] for s in steps)


def step(w: World, t: float, t_end: float, driver: str, view: str, caption: str, speed: float = 1, moment: str | None = None) -> dict:
    lo, hi = max(float(w.t[0]), t), min(float(w.t[-1]), t_end)
    d = dict(t=round(lo, 1), tEnd=round(hi, 1), driver=driver, view=view, speed=speed, caption=caption)
    if moment:
        d["momentId"] = moment
    return d


def tidy(w: World, steps: list[dict], lo: int = 5, hi: int = 12) -> list[dict] | None:
    """Time order, no overlaps, every driver on track, and a total between 4 and 12 minutes."""
    steps = sorted(steps, key=lambda s: s["t"])
    out: list[dict] = []
    for s in steps:
        if not w.order(s["t"]) or s["driver"] not in w.order(s["t"]):
            continue
        if out and s["t"] < out[-1]["tEnd"]:
            if s["t"] - out[-1]["t"] < 15:
                continue
            out[-1]["tEnd"] = s["t"]
        out.append(s)
    out = [s for s in out if s["tEnd"] - s["t"] >= 8]
    while len(out) > hi:
        # drop the step closest in time to its neighbour, never the first or last
        gaps = [out[i + 1]["t"] - out[i - 1]["t"] for i in range(1, len(out) - 1)]
        out.pop(1 + int(np.argmin(gaps)))
    if len(out) < lo:
        return None
    for i, s in enumerate(out):  # stretch short routes, up to the next step
        if length(out) >= MIN_S:
            break
        room = (out[i + 1]["t"] if i + 1 < len(out) else w.t[-1]) - s["tEnd"]
        s["tEnd"] = round(s["tEnd"] + float(np.clip(room, 0, min(45, (MIN_S - length(out)) * s["speed"]))), 1)
    k = length(out) / MAX_S
    if k > 1:
        for s in out:
            s["tEnd"] = round(s["t"] + (s["tEnd"] - s["t"]) / k, 1)
    return out if length(out) >= MIN_S * 0.85 else None


def view_for(m: dict, i: int) -> str:
    return {"pass": "chase", "lead-change": "chase", "pit": "onboard", "retirement": "heli", "safety-car": "map", "red-flag": "map",
            "battle": "onboard", "start": "onboard", "finish": "chase"}.get(m["kind"], ("onboard", "chase", "heli")[i % 3])


def start_step(w: World, c: str, view: str = "onboard") -> dict:
    g = w.grid.get(c)
    ty, _ = w.tyre(c, 1)
    text = (f"On the grid in P{g}" if g and w.standing else f"Starting P{g}" if g else "Starting from the pit lane" if g == 0 else "Lining up") + (f", on {ty}." if ty else ".")
    return step(w, -8, 45, c, view, f"{w.name[c]}. {text}")


PRE = {"pass": 22, "lead-change": 22, "pit": 10, "retirement": 25, "finish": 35, "start": 40, "battle": 5, "fastest-lap": 60}
POST = {"pass": 18, "lead-change": 18, "pit": 8, "retirement": 6, "finish": 8, "start": 6}


def caption_for(w: World, m: dict, c: str, t: float) -> str:
    """The picture as the clip begins. It sets up what follows and never says how it turns out."""
    n, now = w.name[c], where_now(w, c, t)
    kind = m["kind"]
    if kind == "weather" and m["drivers"]:
        return f"{m['title']}. {now}"
    if kind in ("safety-car", "red-flag", "weather") or m["title"] == "Standing restart":
        return f"{m['title']}. {n}: {now}" if now else f"{m['title']}."
    if kind == "pass" or kind == "lead-change" and m["s"] is not None:
        a, b = m["drivers"][:2]
        g = w.gap(a, b, t)
        ta, tb = w.tyre(a, w.lap(a, t)), w.tyre(b, w.lap(b, t))
        near = f"{w.name[a]} is {g:.1f} s behind {w.name[b]}." if g is not None and 0 <= g < 20 else f"{w.name[a]} is catching {w.name[b]}."
        ty = f" {ta[0].capitalize()}, {laps_old(ta[1])}, against {tb[0]}, {laps_old(tb[1])}." if ta[0] and tb[0] and ta[1] is not None and tb[1] is not None else ""
        spot = w.place(m["s"])
        watch = spot.replace("near ", "").replace("after ", "the exit of ").replace("on the way to ", "the run to ")
        return near + ty + (f" Watch {watch}." if watch else "")
    if kind == "pit" and len(m["drivers"]) == 2:
        a, b = m["drivers"]
        return f"{w.name[a]} has already stopped. {w.name[b]} is about to leave the pits. Who is ahead?"
    if kind == "pit":
        return f"{n} heads for the pits. {now}"
    if kind == "start":
        return f"The rest of lap 1. {n}: {now}"
    if kind == "finish":
        return f"The last corners. {n}: {now}" if now else f"{n}, at the end of the lap."
    return f"{n}: {now}"


def clip(w: World, m: dict, c: str, view: str) -> dict:
    t = max(m["t"] - PRE.get(m["kind"], 6), 46 if m["t"] > 60 else w.t[0])
    end = max(m["tEnd"] if m["kind"] in ("pit", "safety-car", "red-flag", "battle") else 0, m["t"] + POST.get(m["kind"], 30))
    return step(w, t, end, c, view, caption_for(w, m, c, t), 1, m["id"])


def stops_of(w: World, c: str) -> list[dict]:
    return [p for p in w.pits if p["d"] == c and p["tOut"] is not None and p["laneS"] < 120]


def driver_story(w: World, M: list[dict], c: str, bare: bool = False) -> list[dict] | None:
    steps = [start_step(w, c)]
    mine = [m for m in M if c in m["drivers"] and m["kind"] not in ("start", "fastest-lap") and m["t"] > 45]
    mine.sort(key=lambda m: -m["score"] - (0.8 if m["kind"] == "pass" and m["drivers"][0] == c else 0))
    chosen: list[dict] = []
    for m in mine:
        if len(chosen) >= 9:
            break
        if all(abs(m["t"] - x["t"]) > 45 for x in chosen):
            chosen.append(m)
    if len(chosen) < 2 and not bare:
        return None
    end = w.retired[c] if w.retired[c] is not None else w.end[c]
    for i, m in enumerate(sorted(chosen, key=lambda m: m["t"])):
        steps.append(clip(w, m, c, view_for(m, i)))
    # fill the longest silences with a look at where the car stands
    while len(steps) < 7:
        ts = sorted([s["t"] for s in steps] + [end])
        k = int(np.argmax(np.diff(ts)))
        if ts[k + 1] - ts[k] < 240:
            break
        t = (ts[k] + ts[k + 1]) / 2
        if w.i(t) and not w.neutral[w.i(t)] and where_now(w, c, t):
            steps.append(step(w, t, t + 60, c, "onboard", f"Lap {w.lap(c, t)}. {where_now(w, c, t)}", 2))
        else:
            break
    if w.retired[c] is None and end > 0 and not any(s["t"] > end - 90 for s in steps):
        steps.append(step(w, end - 40, end + 5, c, "chase", f"The last corners. {where_now(w, c, end - 40)}"))
    return tidy(w, steps)


def pair_story(w: World, M: list[dict], b: dict, others: list[dict]) -> list[dict] | None:
    a, c = b["pair"]
    steps = [start_step(w, b["back"])]
    both = [m for m in M if a in m["drivers"] and c in m["drivers"]]
    for i, m in enumerate(both):
        if m["kind"] in ("pass", "lead-change", "pit"):
            steps.append(clip(w, m, m["drivers"][0], "chase"))
    for o in others:
        hits = o["hits"]
        for j in sorted({0, len(hits) // 3, 2 * len(hits) // 3, len(hits) - 1}):
            lap, g, front, back, t = hits[j]
            who, view = (back, "onboard") if j % 2 == 0 else (front, "chase")
            text = f"{w.name[back]} is {g:.1f} s behind" if who == back else f"{w.name[back]} is {g:.1f} s back"
            steps.append(step(w, t - 3, t + 45, who, view, f"Lap {min(lap + 1, w.total_laps)}, seen from {w.name[who]}. {text}."))
    for d in (a, c):
        for p in stops_of(w, d):
            if b["t0"] - 600 < p["tIn"] < b["t1"] + 600 and not any(abs(p["tIn"] - s["t"]) < 40 for s in steps):
                steps.append(step(w, p["tIn"] - 5, p["tOut"] + 8, d, "onboard", f"{w.name[d]} heads for the pits. {where_now(w, d, p['tIn'] - 5)}"))
    return tidy(w, steps)


def strategy_story(w: World, M: list[dict], a: str, c: str, end: float) -> list[dict] | None:
    steps = [start_step(w, a), step(w, 60, 100, c, "onboard", f"{w.name[c]}. {where_now(w, c, 60)}")]
    for d, e in ((a, c), (c, a)):
        for p in stops_of(w, d):
            if p["tIn"] > end:
                continue
            m = next((m for m in M if m["kind"] == "pit" and d in m["drivers"] and abs(m["t"] - p["tIn"]) < 3), None)
            was = where_now(w, d, p["tIn"] - 10)
            steps.append(step(w, p["tIn"] - 10, p["tOut"] + 12, d, "onboard", f"{w.name[d]} comes in. {was}", 1, m["id"] if m else None))
            t = p["tOut"] + 100
            if t < end and not w.neutral[w.i(t)]:
                steps.append(step(w, t, t + 35, e, "chase", f"{w.name[e]}, after {w.name[d]} has stopped. {where_now(w, e, t)}"))
    steps.append(step(w, end - 45, end + 4, a, "map", f"The last lap. {w.name[a]}: {where_now(w, a, end - 45)}"))
    return tidy(w, steps)


def build_journeys(w: World, M: list[dict], facts: dict) -> list[dict]:
    J: list[dict] = []
    N = w.name

    def add(jid, title, hook, driver, kind, steps):
        if steps:
            J.append(dict(id=jid, title=title, hook=hook, driver=driver, kind=kind, steps=steps, origin="data"))

    # 1. the whole race in short clips
    key = [m for m in M if m["importance"] >= 3 and m["kind"] not in ("start", "fastest-lap")]
    key.sort(key=lambda m: -m["score"])
    chosen: list[dict] = []
    for m in key:
        if len(chosen) < 10 and all(abs(m["t"] - x["t"]) > 60 for x in chosen):
            chosen.append(m)
    front = next((c for c in w.codes if w.grid.get(c) == 1), w.codes[0])
    steps = [start_step(w, front, "heli")]
    for i, m in enumerate(sorted(chosen, key=lambda m: m["t"])):
        who = next((d for d in m["drivers"] if d in w.order(max(m["t"], 0))), None) or (w.order(max(m["t"], 0) + (90 if w.stopped(m["t"]) and m["kind"] != "red-flag" else -5 if m["t"] > 5 else 0)) or [front])[0]
        steps.append(clip(w, m, who, view_for(m, i)))
    add("race-in-short", "The race in short", "The big moments in order, one clip at a time.", None, "story", tidy(w, steps, 5, 11))

    # 2. the battle that lasted longest near the front
    pairs: dict = defaultdict(list)
    for b in facts["battles"]:
        pairs[b["pair"]].append(b)
    used: set = set()

    def weight(bs):
        return sum(min(b["n"], 25) * (5 if b["pos"] == 1 else 3 if b["pos"] <= 3 else 1.8 if b["pos"] <= 6 else 1 if b["pos"] <= 10 else 0.5) for b in bs)


    for pair, bs in sorted(pairs.items(), key=lambda kv: -weight(kv[1])):
        big = max(bs, key=lambda b: b["n"])
        st = pair_story(w, M, big, bs)
        if st:
            x, y = N[big["back"]], N[big["front"]]
            add("battle-" + "-".join(pair).lower(), f"{x} and {y}, nose to tail", f"{len(set(h[0] for b in bs for h in b['hits']))} laps within a second of each other. See it from both cockpits.", big["back"], "battle", st)
            used |= set(pair)
            break

    # 3. two cars from the front of the grid who stopped at different times. Chosen by grid, never by result: the title is read before the race
    top = [c for c in sorted((c for c in w.codes if w.grid.get(c) and w.retired[c] is None), key=lambda c: w.grid[c])[:8] if stops_of(w, c)]
    best = None
    for i, a in enumerate(top):
        for c in top[i + 1 :]:
            sa, sc = stops_of(w, a), stops_of(w, c)
            diff = 3 * abs(len(sa) - len(sc)) + sum(min(abs(p["lap"] - q["lap"]), 15) for p, q in zip(sa, sc)) / 5
            diff += 2 * any({u["a"], u["b"]} == {a, c} for u in facts["undercuts"])
            diff += [q["to"] for q in sa] != [q["to"] for q in sc]
            diff -= 0.25 * (w.grid[a] + w.grid[c])
            if best is None or diff > best[0]:
                best = (diff, a, c)
    if best:
        # name them in grid order so the title does not hint at who came out ahead
        a, c = sorted(best[1:], key=lambda d: w.grid.get(d) or 99)
        add("strategy-" + f"{a}-{c}".lower(), f"Two plans: {N[a]} and {N[c]}", "When to stop, and for which tyres. Follow both cars through their pit stops.", a, "strategy",
            strategy_story(w, M, a, c, min(w.end[a], w.end[c])))

    # 4. the drivers with the most going on
    n_pass = defaultdict(float)
    for m in M:
        for j, d in enumerate(m["drivers"][:2]):
            if m["t"] > 45:
                n_pass[d] += {"pass": 1.0 if j == 0 else 0.4, "lead-change": 1.2, "battle": 0.8, "pit": 0.2}.get(m["kind"], 0.1) * (1 + 0.15 * m["importance"])
    made = 0
    for d in sorted(n_pass, key=lambda d: -n_pass[d] * (0.75 if d in used else 1)):
        if made >= 2:
            break
        st = driver_story(w, M, d)
        if st is None:
            continue
        g = w.grid.get(d)
        at = f"Starts P{g}." if g else "Starts from the pit lane." if g == 0 else ""
        add(f"driver-{d.lower()}", f"Ride with {N[d]}", f"{at} The whole race from one car.".strip(), d, "driver", st)
        made += 1

    # 5. lap one from several cars
    if w.standing:
        lap1 = [q for q in w.laps if q["lap"] == 1 and q["tEnd"] is not None and w.grid.get(q["d"])]
        lap1.sort(key=lambda q: q["tEnd"])
        moved = sorted(lap1, key=lambda q: -abs(w.grid[q["d"]] - (lap1.index(q) + 1)))
        picks: list[str] = [front]
        for q in moved:
            if q["d"] not in picks:
                picks.append(q["d"])
        picks = picks[:5]
        end = lap1[len(lap1) // 2]["tEnd"] if lap1 else 90
        if len(picks) == 5:
            # the same lap five times, so steps overlap on purpose
            st = []
            for i, d in enumerate(picks):
                s = start_step(w, d, ("onboard", "chase")[i % 2])
                s["tEnd"] = round(float(min(end, 70)), 1)
                st.append(s)
            add("first-lap", "Lights out, five cockpits", "Watch the start five times, each time from a different car.", None, "story", st)
    if not J:  # a race with almost nothing in it still gets one ride
        add(f"driver-{front.lower()}", f"Ride with {N[front]}", "The whole race from the car that starts first.", front, "driver", driver_story(w, M, front, True))
    return J[:6]
