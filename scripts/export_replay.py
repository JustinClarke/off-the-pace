"""Export races for the replay page: Bronze parquet -> app/public/data/replay/<raceId>/ and index.json.

Contract: app/src/features/replay/core/types.ts. Spec: _roadmap/_replay/SPEC.md.

  .venv/bin/python scripts/export_replay.py --race 2019_12
  .venv/bin/python scripts/export_replay.py --season 2021 --jobs 4
  .venv/bin/python scripts/export_replay.py --all
  .venv/bin/python scripts/export_replay.py --check            # validate what is on disk

A finished race is skipped unless --force. Every race is written to a temporary folder, checked, then renamed into place, so
a reader never sees half a race and a race that fails its checks is never listed.
"""

from __future__ import annotations

import argparse
import json
import multiprocessing as mp
import re
import shutil
import sys
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from replay import cars as C  # noqa: E402
from replay import check as K  # noqa: E402
from replay import geometry as G  # noqa: E402
from replay.clock import make_clock  # noqa: E402
from replay.journeys import build_journeys  # noqa: E402
from replay.source import ROOT, SkipRace, all_race_ids, load_race  # noqa: E402
from replay.story import World, build_moments, public  # noqa: E402

SCHEMA = 1
OUT = ROOT / "app" / "public" / "data" / "replay"
HEALTH = ROOT / "data" / "cache" / "replay_health"  # git-ignored; one file of numbers per race, and races that failed their checks
STATUS = {"1": "green", "2": "yellow", "4": "sc", "5": "red", "6": "vsc", "7": "vsc"}


def num(v, nd: int = 3):
    """JSON number, or None when the source has nothing."""
    if v is None or pd.isna(v):
        return None
    v = round(float(v), nd)
    return int(v) if nd == 0 else v


def text(v) -> str | None:
    s = "" if v is None else str(v).strip()
    return None if s in ("", "None", "nan", "NaT") else s


def status_spans(ts: pd.DataFrame, shift: float, t_start: float, t_end: float) -> list[dict]:
    """Track status as a full cover of the replay window; neighbours with the same status are one span."""
    ev = sorted({(float(t) - shift, str(s)) for t, s in zip(ts.session_time_s, ts.Status)})
    out = [dict(t0=t_start, t1=t_end, status="green")]
    for t, s in ev:
        s = STATUS.get(s)
        if s is None or t >= t_end:
            continue
        t = max(t, t_start)
        out[-1]["t1"] = t
        if out[-1]["t1"] <= out[-1]["t0"]:
            out.pop()
        if out and out[-1]["status"] == s:
            out[-1]["t1"] = t_end
        else:
            out.append(dict(t0=t, t1=t_end, status=s))
    for q in out:
        q["t0"], q["t1"] = round(q["t0"], 2), round(q["t1"], 2)
    return out


def hold_red(spans: list[dict], restarts: list[float]) -> list[dict]:
    """The feed often goes back to 'clear' minutes before a stopped race resumes. Keep the red flag up until the restart."""
    out: list[dict] = []
    for i, s in enumerate(spans):
        s = dict(s)
        if out and s["t1"] <= out[-1]["t1"]:
            continue
        if out and s["t0"] < out[-1]["t1"]:
            s["t0"] = out[-1]["t1"]
        if s["status"] == "red":
            later_red = min((q["t0"] for q in spans[i + 1 :] if q["status"] == "red"), default=np.inf)
            again = [t for t in restarts if s["t0"] < t < later_red]
            if again:
                s["t1"] = round(max(s["t1"], min(again)), 2)
        out.append(s)
    return out


def lap_rows(r, order: list[str]) -> list[dict]:
    L = r.laps
    first: dict[int, float] = L[L.t1.notna()].groupby("LapNumber").t1.min().to_dict()
    laps_done = sorted(first.items())
    rows = []
    for d in order:
        for q in L[L.Driver == d].itertuples():
            end = num(q.t1)
            down = 0
            if end is not None:
                down = max(0, max((k for k, t in laps_done if t <= q.t1), default=q.LapNumber) - q.LapNumber)
            rows.append(dict(
                d=d, lap=int(q.LapNumber), tStart=num(q.t0), tEnd=end, timeS=num(q.LapTime) if end is not None else None,
                pos=num(q.Position, 0) if end is not None else None,
                gapS=num(q.t1 - first[q.LapNumber]) if end is not None and down == 0 else None, lapsDown=int(down),
                s1=num(q.Sector1Time), s2=num(q.Sector2Time), s3=num(q.Sector3Time), compound=q.Compound,
                tyreAge=num(q.TyreLife, 0), pitIn=bool(np.isfinite(q.PitInTime)),
                pitOut=bool(np.isfinite(q.PitOutTime)) and q.LapNumber > 1, deleted=q.Deleted is True or q.Deleted == 1))
    return rows


def stint_rows(rows: list[dict]) -> list[dict]:
    out: list[dict] = []
    for q in rows:
        s = out[-1] if out and out[-1]["d"] == q["d"] else None
        fresh = s is None or q["pitOut"] and (q["compound"] != s["compound"] or (q["tyreAge"] or 0) <= (s["_age"] or 0)) or (
            q["compound"] is not None and s["compound"] is not None and q["compound"] != s["compound"])
        if fresh:
            age = q["tyreAge"]
            out.append(dict(d=q["d"], n=1 if s is None else s["n"] + 1, compound=q["compound"], lapFrom=q["lap"], lapTo=q["lap"],
                            ageAtStart=None if age is None else max(0, age - 1), _age=age))
        else:
            s["lapTo"], s["_age"] = q["lap"], q["tyreAge"]
            s["compound"] = s["compound"] or q["compound"]
    for s in out:
        del s["_age"]
    return out


def message_rows(r, shift: float, t_start: float, t_end: float, codes: list[str]) -> list[dict]:
    m = r.messages
    if m.empty or "session_time_corrected_s" not in m:
        return []
    by_num = dict(zip(r.results.DriverNumber, r.results.Abbreviation))
    out = []
    for q in m.itertuples():
        t = q.session_time_corrected_s
        if pd.isna(t) or not t_start <= t - shift <= t_end:
            continue
        txt = str(q.message).strip()
        ds = [by_num.get(str(q.RacingNumber), "")] + re.findall(r"\(([A-Z]{3})\)", txt)
        flag = text(q.Flag)
        out.append(dict(t=round(float(t - shift), 2), lap=num(q.Lap, 0), category=str(q.category), flag=flag, text=txt,
                        drivers=[d for d in dict.fromkeys(ds) if d in codes]))
    return sorted(out, key=lambda q: q["t"])


def drove_through(F: C.Field, d: str, a: float, b: float, c0: str | None, c1: str | None) -> bool:
    """In the pit lane without stopping: the whole field following the safety car through, or a drive-through. Not a stop."""
    if not np.isfinite(b) or c0 != c1:
        return False
    v = F.cars[d].channels["speed"][(F.t >= a) & (F.t <= b)]
    return len(v) > 20 and bool((v != 65535).mean() > 0.9) and bool(v.min() > 80)


def drs_zones(U: np.ndarray, opened: np.ndarray, length: float, step: float = 20.0) -> list[dict]:
    """Stretches of track where cars had DRS open, from how often each 20 m bin was used."""
    n = int(round(length / step))
    s = np.mod(U[opened & np.isfinite(U)], 1)
    if len(s) < 40:
        return []
    h = np.bincount(np.clip((s * n).astype(int), 0, n - 1), minlength=n).astype(float)
    h = (h + np.roll(h, 1) + np.roll(h, -1)) / 3
    on = h > 0.2 * np.percentile(h[h > 0], 90)
    if on.all() or not on.any():
        return []
    k0 = int(np.flatnonzero(~on)[0])
    o = np.roll(on, -k0)
    e = np.flatnonzero(np.diff(np.r_[False, o, False].astype(int)))
    out = []
    for a, b in zip(e[::2], e[1::2]):
        if (b - a) * step >= 150:
            out.append(dict(startS=round(float((a + k0) % n * length / n), 1), endS=round(float((b + k0) % n * length / n), 1)))
    return sorted(out, key=lambda z: z["startS"])


def outline_path(line: np.ndarray, rotation_cw: float, pad: float = 4.0, tol: float = 0.35) -> str:
    """Track shape as an SVG path in 0 0 100 100, y down, turned the same way as the big map."""
    a = np.radians(-rotation_cw)
    x = line[:, 0] * np.cos(a) - line[:, 1] * np.sin(a)
    y = -(line[:, 0] * np.sin(a) + line[:, 1] * np.cos(a))
    k = (100 - 2 * pad) / max(np.ptp(x), np.ptp(y))
    p = np.c_[(x - (x.max() + x.min()) / 2) * k + 50, (y - (y.max() + y.min()) / 2) * k + 50]

    def rdp(q):
        if len(q) < 3:
            return q
        d = q[-1] - q[0]
        n = np.hypot(*d)
        h = np.abs((q[:, 0] - q[0, 0]) * d[1] - (q[:, 1] - q[0, 1]) * d[0]) / n if n > 1e-9 else np.hypot(*(q - q[0]).T)
        i = int(np.argmax(h))
        return np.vstack([rdp(q[: i + 1])[:-1], rdp(q[i:])]) if h[i] > tol else q[[0, -1]]

    half = len(p) // 2
    q = np.vstack([rdp(p[: half + 1])[:-1], rdp(np.vstack([p[half:], p[:1]]))[:-1]])
    return "M" + "L".join(f"{a:.1f} {b:.1f}" for a, b in q) + "Z"


def driver_rows(r, F: C.Field) -> list[dict]:
    out = []
    for q in r.results.itertuples():
        if q.Abbreviation not in F.cars:
            continue
        car = F.cars[q.Abbreviation]
        color = str(q.TeamColor).strip("# ").lower()
        team_id = text(q.TeamId) or re.sub(r"[^a-z0-9]+", "_", str(q.TeamName).lower())
        out.append(dict(
            code=q.Abbreviation, number=int(q.DriverNumber), name=str(q.FullName), team=str(q.TeamName), teamId=team_id,
            color=f"#{color}" if re.fullmatch(r"[0-9a-f]{6}", color) else "#888888", grid=num(q.GridPosition, 0),
            finish=num(q.Position, 0), status=str(q.Status), points=num(q.Points, 1),
            retiredT=num(car.retired_t, 1), hasTelemetry=car.has_telemetry))
    return out


def surnames(r, codes: list[str]) -> dict[str, str]:
    last = {q.Abbreviation: str(q.LastName) for q in r.results.itertuples() if q.Abbreviation in codes}
    full = {q.Abbreviation: str(q.FullName) for q in r.results.itertuples()}
    twice = {n for n in last.values() if list(last.values()).count(n) > 1}
    return {c: full[c] if n in twice or not text(n) else n for c, n in last.items()}


def gap_lines(*, from_speed: bool, map_season: str | None, guessed: bool, clock_loose: bool, corners: bool, tyres: bool) -> list[str]:
    """What a viewer should know before the race. Shown before the start, so it never names a driver or says how the race began."""
    out = []
    if from_speed:
        out.append("Each car's place on the map is worked out from its speed and lap times. It can be 15 metres out, and much more behind a safety car.")
    elif guessed:
        out.append("Some places on the map are estimated for part of the race.")
    if map_season:
        out.append(f"The track map is drawn from the {map_season} race.")
    if clock_loose:
        out.append("The clock may need a small adjustment to match your TV picture at the start.")
    if not corners:
        out.append("Corner numbers are not available for this track.")
    if not tyres:
        out.append("Tyre choices are not available for this race.")
    return out


def export_race(race_id: str, out: Path = OUT) -> dict:
    """Builds, writes and checks one race. Returns its health numbers. Raises SkipRace with a reason."""
    began = time.time()
    notes = HEALTH if out == OUT else out / ".health"
    r = load_race(race_id)
    if not any(len(ch.ct) for ch in r.ch.values()):
        raise SkipRace("the source has no car data for this race")
    c = make_clock(r)
    C.add_lap_times(r, c)
    geo = G.build(r, c)
    line, length = geo.line, geo.line.length
    started = [float(t) - c.t0 for t, s in zip(r.session_status.session_time_s, r.session_status.Status) if s == "Started"]
    ev = hold_red(status_spans(r.track_status, c.t0, -1e6, 1e6), started)
    reds = [(s["t0"], s["t1"]) for s in ev if s["status"] == "red"]
    F = C.build_field(r, geo, c, reds)
    moved = C.move_late_stamps(r, F, length)
    if moved:
        F = C.build_field(r, geo, c, reds)
    repaired = C.repair_stamps(r, F, length)
    line_err = np.concatenate([k.line_err for k in F.cars.values()])
    if not line_err.size:
        line_err = np.zeros(1)
    big = int((~(np.abs(line_err) <= C.PREDICT_MAX)).sum())
    # progress is pinned to the lap times, so this is the check that sees positions and lap times on different clocks
    if len(F.late_laps) > 0.1 * r.laps.LapNumber.max():
        raise SkipRace(f"the whole field's positions disagree with the lap times on {len(F.late_laps)} laps")
    if big > 0.03 * len(line_err):
        raise SkipRace(f"positions and lap times disagree by over {C.PREDICT_MAX:.0f} m at {big} of {len(line_err)} crossings")
    drivers = driver_rows(r, F)
    codes = [d["code"] for d in drivers]
    rows = lap_rows(r, codes)
    win = next((d["code"] for d in drivers if d["finish"] == 1), codes[0])
    total = max((q["lap"] for q in rows if q["d"] == win and q["tEnd"] is not None), default=r.total_laps)
    comp = {(q["d"], q["lap"]): q["compound"] for q in rows}
    pits = []
    for d in codes:
        for lap, a, b in C.pit_windows(r.laps[r.laps.Driver == d], c):
            if a > F.t_end or drove_through(F, d, a, b, comp.get((d, lap)), comp.get((d, lap + 1))):
                continue
            pits.append(dict(d=d, lap=lap, tIn=num(a), tOut=num(b) if np.isfinite(b) else None,
                             laneS=num(b - a) if np.isfinite(b) else None, **{"from": comp.get((d, lap))}, to=comp.get((d, lap + 1))))
    pits.sort(key=lambda p: p["tIn"])

    n5 = int(round(length / 5))
    cl = line.at(np.arange(n5) * length / n5)
    corners_src = r.corners
    rotation = r.rotation
    if not len(corners_src):  # no markers of its own: turn the map like another race at the same place
        for rid in ([geo.donor] if geo.donor else []) + G.donors(r, any_feed=True):
            other = load_race(rid, channels=False)
            if len(other.corners):
                rotation = other.rotation
                corners_src = other.corners if geo.borrowed and rid == geo.donor else corners_src
                break
    corners = []
    if len(corners_src):
        x, y = corners_src.X.to_numpy(float) / 10, corners_src.Y.to_numpy(float) / 10
        from replay.track import project

        s, _ = project(line, x, y, corners_src.Distance.to_numpy(float), half=600)
        for q, sx, xx, yy in zip(corners_src.itertuples(), s, x, y):
            corners.append(dict(number=int(q.Number), letter=text(q.Letter) or "", s=round(float(sx % length), 1), x=round(float(xx), 1), y=round(float(yy), 1)))

    U = np.stack([F.cars[d].progress for d in codes])
    speed = np.stack([np.where(F.cars[d].channels["speed"] == 65535, np.nan, F.cars[d].channels["speed"] / 10.0) for d in codes])
    opened = np.stack([F.cars[d].channels["drs"] == 2 for d in codes])
    sect = []
    for col in ("Sector1SessionTime", "Sector2SessionTime"):
        v = []
        for q in G.clean_laps(r, 4, 40).itertuples():
            t = getattr(q, col) - c.lap_late - c.t0
            if np.isfinite(t) and q.Driver in codes:
                u = np.interp(t, F.t, F.cars[q.Driver].progress) - (q.LapNumber - 1)
                if 0.02 < u < 0.98:
                    v.append(u)
        sect.append(float(np.median(v)) * length if len(v) >= 5 else None)
    w = r.weather
    weather = [dict(t=round(float(q.session_time_s - c.t0), 1), air=num(q.ambient_temp_c, 1), track=num(q.track_temp_c, 1), rain=bool(q.rainfall_flag),
                    windMs=num(q.wind_speed_ms, 1), windDeg=num(q.wind_direction, 0))
               for q in w.itertuples() if F.t_start - 60 <= q.session_time_s - c.t0 <= F.t_end]
    status = hold_red(status_spans(r.track_status, c.t0, F.t_start, F.t_end), started)
    restarts = [t for t in started if t > 60 and any(a < t for a, _ in reds)]

    away = r.laps[r.laps.LapNumber == 1].PitOutTime - c.t0
    left_pits = not c.standing and bool((away > 0).mean() > 0.6)
    names = surnames(r, codes)
    by = {d["code"]: d for d in drivers}
    world = World(codes=codes, name=names, grid={d: by[d]["grid"] for d in codes}, finish={d: by[d]["finish"] for d in codes},
                  reason={d: by[d]["status"] for d in codes}, retired={d: by[d]["retiredT"] for d in codes}, t=F.t, U=U, speed=speed,
                  drs_open=opened, length=length, corners=corners, laps=rows, pits=pits, status=status, weather=weather,
                  total_laps=total, standing=c.standing, from_pits=left_pits, restarts=restarts,
                  guess=np.zeros(U.shape, bool) if r.season <= G.OLD_FEED else np.stack([F.cars[d].rough if F.cars[d].rough is not None else np.zeros(len(F.t), bool) for d in codes]))
    M, facts = build_moments(world)
    J = build_journeys(world, M, facts)

    guessed = any(((F.cars[d].flags[m] & C.INTERP) > 0).mean() > 0.1 for d in codes if F.cars[d].has_telemetry
                  and (m := (F.t > 60) & (F.t < (F.cars[d].retired_t if F.cars[d].retired_t is not None else F.t_end))).any())
    gaps = gap_lines(from_speed=geo.borrowed or r.season <= G.OLD_FEED, map_season=geo.donor.split("_")[0] if geo.borrowed else None, guessed=guessed,
                     clock_loose=not c.standing, corners=bool(corners), tyres=any(q["compound"] is not None for q in rows))
    # not said to viewers, because it would hint at how someone's race went; kept for us in the health notes
    unsaid = [f"{names[d]}: no car data" for d in codes if not F.cars[d].has_telemetry]
    unsaid += [f"{q.FullName}: in the results but not in the race data" for q in r.results.itertuples() if q.Abbreviation not in codes]

    utc = (r.t0_date + pd.to_timedelta(c.t0, unit="s")).isoformat(timespec="milliseconds") + "Z" if r.t0_date is not None else None
    n = len(F.t)
    race = dict(
        schema=SCHEMA, raceId=race_id, season=r.season, round=r.round, name=r.name, circuit=r.location, country=r.country, date=r.date,
        totalLaps=int(total), scheduledLaps=max(r.scheduled_laps, int(total)), tStart=F.t_start, tEnd=F.t_end, lightsOutUtc=utc, drivers=drivers,
        track=dict(centerline=[round(float(v), 2) for v in cl.ravel()], lengthM=round(length, 2), rotationDeg=round((360 - rotation) % 360, 1),
                   corners=corners, pitLane=[round(float(v), 2) for v in geo.pit.ravel()] if geo.pit is not None else None,
                   sectorS=[round(sect[0], 1), round(sect[1], 1)] if None not in sect and sect[0] < sect[1] else None,
                   drsZones=drs_zones(U, opened, length)),
        laps=rows, stints=stint_rows(rows), pits=pits, status=status, messages=message_rows(r, c.t0, F.t_start, F.t_end, codes),
        weather=weather, moments=[public(m) for m in M], journeys=J,
        positions=dict(file="positions.bin", hz=C.HZ, n=n, drivers=codes), gaps=gaps)

    tmp = out / f".tmp-{race_id}"
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "car").mkdir(parents=True)

    def dm(v):
        q = np.where(np.isfinite(v), np.round(v * 10), -32768)
        if (np.abs(q[q != -32768]) > 32767).any():
            raise ValueError("track is too big for Int16 decimetres")
        return q.astype("<i2")

    X, Y = np.stack([F.cars[d].x for d in codes]), np.stack([F.cars[d].y for d in codes])
    FL = np.stack([F.cars[d].flags for d in codes]).astype(np.uint8)
    (tmp / "positions.bin").write_bytes(U.astype("<f4").tobytes() + dm(X).tobytes() + dm(Y).tobytes() + FL.tobytes())
    for d in codes:
        ch = F.cars[d].channels
        (tmp / "car" / f"{d}.bin").write_bytes(b"".join([ch["speed"].astype("<u2").tobytes(), ch["rpm"].astype("<u2").tobytes()] +
                                                      [ch[k].tobytes() for k in ("throttle", "brake", "gear", "drs")]))
    (tmp / "race.json").write_text(json.dumps(race, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    offs = np.concatenate([k.offset for k in F.cars.values()]) if any(len(k.offset) for k in F.cars.values()) else np.zeros(1)
    rep = K.check_race(tmp)
    health = dict(
        race=race_id, order=rep["order"], order_n=rep["order_n"], off_med=float(np.median(np.abs(offs))), off_p99=float(np.percentile(np.abs(offs), 99)),
        line_p50=float(np.median(np.abs(line_err))), line_p99=float(np.percentile(np.abs(line_err), 99)), line_big=big,
        started=round(c.started - c.t0, 2), lap1=round(c.lap1, 2), launch=c.launch, launch_n=c.launch_n, t0_source=c.source, lap_late=round(c.lap_late, 2),
        car_late=round(F.car_late, 3), warp=round(F.warp), stamps_dropped=F.dropped, dead_laps=F.dead_laps, old_late={k: round(v, 2) for k, v in F.old_late.items()}, positions_rejected=F.rejected, donor=geo.donor, unsaid=unsaid, stamps_moved=moved, late_laps=F.late_laps, stamps_repaired=repaired, notes=geo.notes, length=round(length), key=sum(m["importance"] >= 3 for m in M),
        moments=len(M), journeys=len(J), passes=len(facts["passes"]), errors=rep["errors"], pos_mb=(tmp / "positions.bin").stat().st_size / 1e6,
        json_kb=(tmp / "race.json").stat().st_size / 1e3, car_kb=n * 8 / 1e3, secs=0.0)
    if rep["errors"]:
        bad = notes / f"failed-{race_id}"
        shutil.rmtree(bad, ignore_errors=True)
        bad.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(tmp, bad)
        raise SkipRace("failed its checks: " + "; ".join(rep["errors"][:4]))
    health["secs"] = round(time.time() - began, 1)
    notes.mkdir(parents=True, exist_ok=True)
    (notes / f"{race_id}.json").write_text(json.dumps(health, indent=1, default=float))  # names drivers: never in the public folder
    dst, old = out / race_id, out / f".old-{race_id}"
    shutil.rmtree(old, ignore_errors=True)
    if dst.exists():
        dst.rename(old)
    tmp.rename(dst)
    shutil.rmtree(old, ignore_errors=True)
    shutil.rmtree(notes / f"failed-{race_id}", ignore_errors=True)
    return health


def build_index(out: Path = OUT) -> int:
    """index.json from what is on disk. Only fields that give nothing away."""
    races = []
    for p in sorted(out.glob("[0-9]*/race.json"), key=lambda p: tuple(int(v) for v in p.parent.name.split("_"))):
        r = json.loads(p.read_text())
        cl = np.array(r["track"]["centerline"]).reshape(-1, 3)
        wet_laps = sum(q["compound"] in ("INTERMEDIATE", "WET") for q in r["laps"])
        rain = [q["rain"] for q in r["weather"] if q["t"] >= 0]
        no_tyres = all(q["compound"] is None for q in r["laps"])
        races.append(dict(
            raceId=r["raceId"], season=r["season"], round=r["round"], name=r["name"], circuit=r["circuit"], country=r["country"], date=r["date"],
            laps=r["scheduledLaps"], durationS=round(max(q["tEnd"] or 0 for q in r["laps"])), outline=outline_path(cl, r["track"]["rotationDeg"]),
            wet=wet_laps >= 0.05 * len(r["laps"]) or (no_tyres and any(rain)),
            safetyCars=sum(s["status"] == "sc" and s["t1"] > 0 for s in r["status"]),
            redFlags=sum(s["status"] == "red" and s["t1"] > 0 for s in r["status"]),
            bytes=sum(f.stat().st_size for f in p.parent.rglob("*") if f.is_file())))
    tmp = out / ".index.json.tmp"
    tmp.write_text(json.dumps(dict(schema=SCHEMA, races=races), ensure_ascii=False, separators=(",", ":")))
    tmp.replace(out / "index.json")
    return len(races)


def summary(h: dict) -> str:
    launch = "none" if h["launch"] is None else f"{h['launch']:+.2f}"
    return (f"{h['race']:>8}  ok  order {h['order']:.1f}% of {h['order_n']}  off-line {h['off_med']:.1f}/{h['off_p99']:.1f} m  at-line {h['line_p50']:.1f}/{h['line_p99']:.1f} m"
            f"  t0 {h['t0_source']} (started {h['started']:+.2f}, lap1 {h['lap1']:+.2f}, launch {launch} x{h['launch_n']})  car late {h['car_late']:+.2f}"
            f"  warp {h['warp']} m  bad stamps {h['stamps_dropped']}, bad positions {h['positions_rejected']}, dead laps {h['dead_laps']}  moments {h['key']}/{h['moments']}  journeys {h['journeys']}  {h['pos_mb']:.1f} MB + {h['json_kb']:.0f} kB + {h['car_kb']:.0f} kB/car  {h['secs']} s"
            + (f"  track from {h['donor']}" if h["donor"] else ""))


def worker(race_id: str) -> tuple[str, str, str]:
    try:
        return race_id, "ok", summary(export_race(race_id))
    except SkipRace as e:
        return race_id, "skip", f"{race_id:>8}  SKIPPED  {e}"
    except Exception as e:  # one bad race must not stop the rest
        return race_id, "fail", f"{race_id:>8}  FAILED  {type(e).__name__}: {e}\n{traceback.format_exc(limit=-4)}"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--race", action="append", help="race id such as 2019_12; can be repeated")
    ap.add_argument("--season", type=int)
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--jobs", type=int, default=1, help="parallel races, at most 4")
    ap.add_argument("--force", action="store_true", help="export again even if the race is there")
    ap.add_argument("--check", action="store_true", help="validate the exported files and exit")
    a = ap.parse_args(argv)
    ids = list(a.race or []) + (all_race_ids(a.season) if a.season else []) + (all_race_ids() if a.all else [])
    OUT.mkdir(parents=True, exist_ok=True)
    if a.check:
        ids = ids or sorted((p.parent.name for p in OUT.glob("[0-9]*/race.json")), key=lambda s: tuple(int(v) for v in s.split("_")))
        bad = 0
        for rid in ids:
            rep = K.check_race(OUT / rid)
            bad += bool(rep["errors"])
            print(f"{rid:>8}  {'BAD' if rep['errors'] else 'ok '}  order {rep['order']:.1f}% of {rep['order_n']}  " + "; ".join(rep["errors"]))
        errs = K.check_index(OUT)
        print("   index ", "; ".join(errs) or "ok")
        return 1 if bad or errs else 0
    if not ids:
        ap.error("give --race, --season, --all or --check")
    todo = [i for i in dict.fromkeys(ids) if a.force or not (OUT / i / "race.json").exists()]
    if len(todo) < len(set(ids)):
        print(f"{len(set(ids)) - len(todo)} already exported (use --force to redo)")
    jobs = max(1, min(4, a.jobs, len(todo) or 1))
    failed = 0
    if jobs > 1:
        with mp.get_context("spawn").Pool(jobs, maxtasksperchild=8) as pool:
            for _, state, msg in pool.imap_unordered(worker, todo):
                failed += state == "fail"
                print(msg, flush=True)
    else:
        for rid in todo:
            _, state, msg = worker(rid)
            failed += state == "fail"
            print(msg, flush=True)
    print(f"index.json: {build_index()} races")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
