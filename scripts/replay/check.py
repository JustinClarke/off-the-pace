"""Validate exported files against the contract. Reads only what is on disk, so it also catches writing mistakes."""

from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np

SPOILERS = {"finish", "points", "winner", "position", "status", "retiredT", "moments", "journeys", "drivers", "podium", "gaps"}
MAX_KMH = 380  # over one second; anything above this is a car darting, not driving
PLUMBING = re.compile(r"\b(source|feed|data|file|telemetry|sample|missing|usable|standing|retired|did not|minutes?)\b", re.I)
INDEX_KEYS = {"raceId", "season", "round", "name", "circuit", "country", "date", "laps", "durationS", "outline", "wet", "safetyCars", "redFlags", "bytes"}


def read_positions(d: Path, race: dict):
    p = race["positions"]
    m, n = len(p["drivers"]), p["n"]
    b = (d / p["file"]).read_bytes()
    if len(b) != m * n * 9:
        raise ValueError(f"positions.bin is {len(b)} bytes, expected {m * n * 9}")
    k = m * n
    return (np.frombuffer(b, "<f4", k).reshape(m, n), np.frombuffer(b, "<i2", k, k * 4).reshape(m, n),
            np.frombuffer(b, "<i2", k, k * 6).reshape(m, n), np.frombuffer(b, "u1", k, k * 8).reshape(m, n))


def order_agreement(race: dict, U: np.ndarray) -> tuple[float, int, list]:
    """Share of lap ends where counting cars ahead in `progress` gives the official position."""
    p = race["positions"]
    row = {c: i for i, c in enumerate(p["drivers"])}
    good, n, bad = 0, 0, []
    out = {d["code"]: d["retiredT"] for d in race["drivers"]}
    for q in race["laps"]:
        if q["tEnd"] is None or q["pos"] is None:
            continue
        f = (q["tEnd"] - race["tStart"]) * p["hz"]
        i = int(np.floor(f))
        if i + 1 >= p["n"]:
            continue
        u = U[:, i] * (1 - (f - i)) + U[:, i + 1] * (f - i)
        me = u[row[q["d"]]]
        if not np.isfinite(me):
            bad.append((q["d"], q["lap"], "no progress"))
            n += 1
            continue
        alive = np.array([out[c] is None or out[c] > q["tEnd"] for c in p["drivers"]])
        rank = 1 + int(np.sum((u > me + 1e-5) & alive))
        n += 1
        if rank == q["pos"]:
            good += 1
        else:
            bad.append((q["d"], q["lap"], q["pos"], rank))
    return 100 * good / max(n, 1), n, bad


def shown_early(race: dict) -> list[str]:
    """Faults in the text a viewer reads before the race: driver names or plumbing words in gaps, a promised length in journeys."""
    names = [w for d in race["drivers"] for w in (d["name"], d["name"].split()[-1], d["code"])]
    out = [f"gap line gives something away: {g}" for g in race["gaps"] if PLUMBING.search(g) or any(re.search(rf"\b{re.escape(n)}\b", g) for n in names)]
    return out + [f"journey {j['id']} promises a length" for j in race["journeys"] if re.search(r"\bminutes?\b", j["title"] + " " + j["hook"], re.I)]


def grid_order(race: dict, U: np.ndarray, X: np.ndarray, Y: np.ndarray) -> list[str]:
    """At a standing start the cars must be on the road in grid order. Cars off the racing line, or far from their slot, are in
    the pit lane and are left out."""
    if not any(m["kind"] == "start" and m["title"] == "Lights out" for m in race["moments"]):
        return []
    i = int(round(-race["tStart"] * race["positions"]["hz"]))
    length = race["track"]["lengthM"]
    cl = np.array(race["track"]["centerline"]).reshape(-1, 3)
    row = {c: k for k, c in enumerate(race["positions"]["drivers"])}
    cars = [(d["grid"], d["code"], float(U[row[d["code"]], i]) * length) for d in race["drivers"] if d["grid"] and np.isfinite(U[row[d["code"]], i])]
    if len(cars) < 2:
        return ["no cars on the grid at t = 0"]
    pole = float(np.median([s + 8 * (g - 1) for g, _, s in cars]))
    on = []
    for g, c, s in sorted(cars):
        k = row[c]
        off = np.hypot(X[k, i] / 10 - cl[:, 0], Y[k, i] / 10 - cl[:, 1]).min()
        if off < 6 and abs(s - (pole - 8 * (g - 1))) < 100:
            on.append((g, c, s))
    out = [f"grid: {b[1]} (P{b[0]}) is level with or ahead of {a[1]} (P{a[0]}) at t = 0" for a, b in zip(on, on[1:]) if b[2] >= a[2] - 1]
    if len(on) < 0.6 * len(cars):
        out.append(f"grid: only {len(on)} of {len(cars)} cars are near their slots at t = 0")
    return out


def dot_jumps(U: np.ndarray, X: np.ndarray, Y: np.ndarray, length: float) -> np.ndarray:
    """Metres each drawn dot moves between samples beyond what its progress moves; NaN where the car is missing."""
    x, y = (np.where(v == -32768, np.nan, v / 10) for v in (X, Y))
    return np.hypot(np.diff(x), np.diff(y)) - np.diff(U) * length


def check_race(d: Path) -> dict:
    E: list[str] = []
    race = json.loads((d / "race.json").read_text())
    codes = race["positions"]["drivers"]
    n, hz = race["positions"]["n"], race["positions"]["hz"]
    length = race["track"]["lengthM"]
    try:
        U, X, Y, F = read_positions(d, race)
    except ValueError as e:
        return dict(errors=[str(e)], order=0.0, order_n=0, bad=[])
    if codes != [q["code"] for q in race["drivers"]] or len(set(codes)) != len(codes):
        E.append("driver lists differ or repeat")
    if not race["tStart"] <= 0 < race["tEnd"]:
        E.append("replay window does not contain t = 0")
    if abs(race["tStart"] + (n - 1) / hz - race["tEnd"]) > 1 / hz + 1e-6:
        E.append("n, hz and tEnd do not agree")
    for i, c in enumerate(codes):
        u = U[i][np.isfinite(U[i])]
        if len(u) == 0:
            continue
        if (np.diff(u) < 0).any():
            E.append(f"{c}: progress goes backwards")
        if len(u) > 1 and np.diff(u).max() * length > 110 / hz * 1.6 and np.isfinite(U[i]).all():
            j = int(np.argmax(np.diff(u)))
            if np.diff(u).max() * length > 200:
                E.append(f"{c}: jumps {np.diff(u).max() * length:.0f} m at t={race['tStart'] + j / hz:.0f}")
        k = int(round(hz))
        fast = (U[i][k:] - U[i][:-k]) * length * 3.6
        if np.nanmax(np.r_[0, fast]) > MAX_KMH:
            E.append(f"{c}: {np.nanmax(fast):.0f} km/h over 1 s at t={race['tStart'] + int(np.nanargmax(fast)) / hz:.0f}")
        if u.max() > race["totalLaps"] + 1.2 or u.min() < -2:
            E.append(f"{c}: progress {u.min():.2f}..{u.max():.2f} for {race['totalLaps']} laps")
        if ((X[i] == -32768) != (Y[i] == -32768)).any():
            E.append(f"{c}: x and y missing at different times")
    if (F > 7).any():
        E.append("unknown flag bits")
    # progress at each timing-line crossing is the lap number
    row = {c: i for i, c in enumerate(codes)}
    miss = []
    for q in race["laps"]:
        if q["tEnd"] is None or not race["tStart"] <= q["tEnd"] < race["tEnd"] - 1:
            continue
        f = (q["tEnd"] - race["tStart"]) * hz
        i = int(f)
        u = U[row[q["d"]]]
        v = u[i] * (1 - (f - i)) + u[i + 1] * (f - i)
        if not abs(v - q["lap"]) * length < 40:
            miss.append((q["d"], q["lap"], None if np.isnan(v) else round(float(v - q["lap"]) * length)))
    miss = [m for m in miss if m[2] is not None]  # no progress at all is a gap in the data, not a contradiction
    if miss:
        E.append(f"{len(miss)} laps where progress at the line is not the lap number, e.g. {miss[:4]}")
    cl = np.array(race["track"]["centerline"]).reshape(-1, 3)
    step = np.hypot(*(np.roll(cl[:, :2], -1, 0) - cl[:, :2]).T)
    if step.max() > 8 or step.min() < 3 or not 2500 < length < 7500:
        E.append(f"centreline spacing {step.min():.1f}..{step.max():.1f} m, length {length:.0f}")
    # drawn place and progress must describe the same spot
    s = np.mod(U, 1) * length / 5
    k = np.where(np.isfinite(s), s, 0).astype(int) % len(cl)
    ok = np.isfinite(U) & (X != -32768) & ((F & 1) == 0)
    dist = np.hypot(X / 10 - cl[k, 0], Y / 10 - cl[k, 1])[ok]
    p99 = float(np.percentile(dist, 99)) if len(dist) else 0.0
    if p99 > 60:
        E.append(f"x, y is {p99:.0f} m from progress (p99)")
    jump = np.nan_to_num(dot_jumps(U, X, Y, length), nan=0.0)
    if jump.max() > 40:
        i, j = np.unravel_index(int(jump.argmax()), jump.shape)
        E.append(f"{codes[i]}: drawn place jumps {jump.max():.0f} m at t={race['tStart'] + j / hz:.0f}")
    for c in codes:
        b = (d / "car" / f"{c}.bin").read_bytes() if (d / "car" / f"{c}.bin").exists() else b""
        if len(b) != n * 8:
            E.append(f"{c}: car file is {len(b)} bytes, expected {n * 8}")
            continue
        sp = np.frombuffer(b, "<u2", n)
        thr, br, ge, dr = (np.frombuffer(b, "u1", n, n * (4 + j)) for j in range(4))
        if ((sp > 4000) & (sp != 65535)).any() or ((thr > 100) & (thr != 255)).any() or ((br > 1) & (br != 255)).any() or ((ge > 8) & (ge != 255)).any() or ((dr > 2) & (dr != 255)).any():
            E.append(f"{c}: car value out of range")
    st = race["status"]
    if st[0]["t0"] > race["tStart"] or abs(st[-1]["t1"] - race["tEnd"]) > 0.1 or any(abs(a["t1"] - b["t0"]) > 0.01 for a, b in zip(st, st[1:])):
        E.append("status does not cover the window")
    ids = {m["id"] for m in race["moments"]}
    if len(ids) != len(race["moments"]):
        E.append("moment ids repeat")
    key = sum(m["importance"] >= 3 for m in race["moments"])
    if key > 30:
        E.append(f"{key} key moments")
    for m in race["moments"]:
        if not race["tStart"] <= m["t"] <= m["tEnd"] <= race["tEnd"] or not 1 <= m["importance"] <= 5 or any(c not in codes for c in m["drivers"]):
            E.append(f"moment {m['id']} is out of range")
    for j in race["journeys"]:
        for q in j["steps"]:
            i = int((q["t"] - race["tStart"]) * hz)
            if q["t"] >= q["tEnd"] or q["driver"] not in row or not np.isfinite(U[row[q["driver"]], i]) or q.get("momentId", next(iter(ids))) not in ids:
                E.append(f"journey {j['id']} has a bad step at {q['t']}")
    E += shown_early(race)
    E += grid_order(race, U, X, Y)
    order, cnt, bad = order_agreement(race, U)
    if order < 95:
        E.append(f"order agrees at only {order:.1f}% of lap ends")
    return dict(errors=E, order=order, order_n=cnt, bad=bad, xy_p99=p99)


def check_index(out: Path) -> list[str]:
    ix = json.loads((out / "index.json").read_text())
    E = []
    for q in ix["races"]:
        if set(q) != INDEX_KEYS:
            E.append(f"{q.get('raceId')}: index keys {sorted(set(q) ^ INDEX_KEYS)}")
        if not (out / q["raceId"] / "race.json").exists():
            E.append(f"{q['raceId']} is listed but missing")
    if set().union(*(set(q) for q in ix["races"])) & SPOILERS:
        E.append("index gives results away")
    for p in out.rglob("*"):
        q = p.relative_to(out)
        if p.is_file() and not (str(q) == "index.json" or len(q.parts) == 2 and q.name in ("race.json", "positions.bin") or len(q.parts) == 3 and q.parts[1] == "car" and q.suffix == ".bin"):
            E.append(f"{q} does not belong in the public folder")
    return E
