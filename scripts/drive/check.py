"""Validate exported time-trial files against app/src/features/drive/core/types.ts, reading only what is on disk."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

SOURCES = {"surveyed", "part-surveyed", "estimated"}
G = 9.81
MAX_G = 7.0  # sideways, sustained over a tenth of a second; real peaks are 5 to 6


def car_path(track: dict, ghost: dict) -> tuple[np.ndarray, np.ndarray]:
    """World x, y of the ghost, on the centreline as the game draws it."""
    from .road import as_drawn

    p = np.array(track["track"]["centerline"]).reshape(-1, 3)
    c = as_drawn(p, track["track"]["lengthM"])
    s, lat = np.array(ghost["s"]), np.array(ghost["lat"])
    q = c.at(s)[:, :2] - c.normal_at(s) * lat[:, None]
    return q[:, 0], q[:, 1]


def ghost_numbers(track: dict, g: dict) -> dict:
    s, lat, v = (np.array(g[k], float) for k in ("s", "lat", "v"))
    hz = g["hz"]
    x, y = car_path(track, g)
    dx, dy = np.gradient(x) * hz, np.gradient(y) * hz
    speed = np.hypot(dx, dy)
    # acceleration over about 0.2 s: positions are rounded, and a car cannot change it faster than that
    k = np.ones(5) / 5
    sm = lambda a: np.convolve(a, k, "valid")  # noqa: E731
    ax, ay = np.gradient(sm(dx)) * hz, np.gradient(sm(dy)) * hz
    vx, vy = sm(dx), sm(dy)
    sp = np.maximum(np.hypot(vx, vy), 1)
    side, along = (vx * ay - vy * ax) / sp / G, (vx * ax + vy * ay) / sp / G
    n = len(track["widths"]["left"])
    L = track["track"]["lengthM"]
    at = lambda a: np.interp(np.mod(s, L), np.arange(n) * L / n, a, period=L)  # noqa: E731
    room = np.minimum(at(track["widths"]["right"]) - lat, at(track["widths"]["left"]) + lat)
    return dict(speed_diff=float(np.abs(speed - v)[1:-1].max()), side_g=float(np.abs(side).max()), side_g99=float(np.percentile(np.abs(side), 99)),
                brake_g=float(-along.min()), power_g=float(along.max()), room=float(room.min()), inside=float((room >= 1).mean() * 100),
                vmin=float(v.min() * 3.6), vmax=float(v.max() * 3.6))


def check_race(d: Path, race_id: str | None = None) -> tuple[list[str], dict]:
    bad: list[str] = []
    t = json.loads((d / "track.json").read_text())
    k = t["track"]
    p = np.array(k["centerline"], float)
    n = len(p) // 3
    L = k["lengthM"]
    say = lambda ok, m: None if ok else bad.append(m)  # noqa: E731
    say(t["schema"] == 1 and t["raceId"] == (race_id or d.name), "schema or raceId")
    say(len(p) == n * 3 and np.isfinite(p).all(), "centreline is not whole points")
    p = p.reshape(-1, 3)
    seg = np.hypot(*np.diff(np.vstack([p, p[:1]])[:, :2], axis=0).T)
    say(abs(seg.sum() / L - 1) < 0.002, f"lengthM {L} but the points add up to {seg.sum():.1f}")
    say(seg.max() < seg.mean() * 1.1 and seg.min() > seg.mean() * 0.85, f"spacing {seg.min():.2f} to {seg.max():.2f} m")
    for key, a in (("left", t["widths"]["left"]), ("right", t["widths"]["right"]), ("racingLine", t["racingLine"])):
        say(len(a) == n and np.isfinite(np.array(a, float)).all(), f"{key} is not one number per point")
    if bad:
        return bad, {}  # the rest needs whole arrays
    wl, wr, rl = (np.array(a, float) for a in (t["widths"]["left"], t["widths"]["right"], t["racingLine"]))
    say(min(wl.min(), wr.min()) > 1.5 and max(wl.max(), wr.max()) < 25, "a width is out of range")
    room = np.minimum(wr - rl, wl + rl)
    say((room > 0).all(), f"racing line leaves the road by {-room.min():.1f} m")
    say(t["widthSource"] in SOURCES, "widthSource")
    cs = [c["s"] for c in k["corners"]]
    say(all(0 <= s < L for s in cs) and cs == sorted(cs), "corners out of order")
    say(k["sectorS"] is None or 0 < k["sectorS"][0] < k["sectorS"][1] < L, "sectorS")
    say(all(0 <= z[e] <= L for z in k["drsZones"] for e in ("startS", "endS")), "drsZones")
    G_ = t["ghosts"]
    say(len(G_) > 0 and [g["timeS"] for g in G_] == sorted(g["timeS"] for g in G_), "ghosts missing or not fastest first")
    rows = {}
    for info in G_:
        f = d / "ghost" / f"{info['driver']}.json"
        if not f.exists():
            bad.append(f"{info['driver']}: no file")
            continue
        g = json.loads(f.read_text())
        c = info["driver"]
        say(all(g[q] == info[q] for q in info), f"{c}: file and list differ")
        m = len(g["s"])
        say(all(len(g[q]) == m for q in ("lat", "v", "throttle", "brake", "gear", "drs")), f"{c}: arrays differ in length")
        s = np.array(g["s"], float)
        say((m - 1) / g["hz"] >= g["timeS"] - 1e-9 > (m - 2) / g["hz"], f"{c}: last sample is not the first at or after the lap time")
        say(s[0] == 0 and (np.diff(s) > 0).all(), f"{c}: s does not rise from 0")
        end = float(np.interp(g["timeS"], np.arange(m) / g["hz"], s))
        say(abs(end - L) < 0.1, f"{c}: {end - L:+.2f} m from the line at the lap time")
        say(min(g["throttle"]) >= 0 and max(g["throttle"]) <= 1 and {*g["brake"], *g["drs"]} <= {0, 1} and min(g["gear"]) >= 1, f"{c}: channel range")
        q = rows[c] = ghost_numbers(t, g)
        say(q["speed_diff"] < 2, f"{c}: path speed and v differ by {q['speed_diff']:.1f} m/s")
        say(q["side_g"] < MAX_G, f"{c}: {q['side_g']:.1f} g sideways")
        say(q["room"] > 0, f"{c}: leaves the road by {-q['room']:.1f} m")
    return bad, dict(room_min=float(room.min()), inside=float((room >= 0.99).mean() * 100), width=float(np.median(wl + wr)), ghosts=rows)


def check_index(out: Path) -> list[str]:
    q = json.loads((out / "index.json").read_text())
    bad = [] if q["schema"] == 1 else ["schema"]
    have = {p.parent.name for p in out.glob("[0-9]*/track.json")}
    ids = [t["raceId"] for t in q["tracks"]]
    if set(ids) != have or len(ids) != len(have):
        bad.append(f"lists {len(ids)} tracks, {len(have)} on disk")
    return bad + [f"{t['raceId']}: outline" for t in q["tracks"] if not t["outline"].startswith("M")]
