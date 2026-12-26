"""Export tracks and ghosts for the time trial: app/public/data/drive/index.json, <raceId>/track.json, <raceId>/ghost/<CODE>.json.

Contract: app/src/features/drive/core/types.ts. Spec: _roadmap/_drive/SPEC.md.

  .venv/bin/python scripts/export_drive.py --race 2023_16
  .venv/bin/python scripts/export_drive.py --all --jobs 3      # one race per circuit layout since 2020, and 2023_16
  .venv/bin/python scripts/export_drive.py --check             # validate what is on disk
  .venv/bin/python scripts/export_drive.py --fit               # refit scripts/drive/assume.json from the surveyed circuits

Needs the race in app/public/data/replay (scripts/export_replay.py) and in data/bronze. Each race is written to a temporary
folder, checked, then renamed into place.
"""

from __future__ import annotations

import argparse
import json
import multiprocessing as mp
import shutil
import sys
import time
import traceback
from dataclasses import replace
from functools import lru_cache
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np  # noqa: E402
from drive import assume, ghost, path, road, survey  # noqa: E402
from drive import check as K  # noqa: E402
from export_replay import OUT as REPLAY  # noqa: E402
from export_replay import outline_path  # noqa: E402
from replay import cars as C  # noqa: E402
from replay import geometry as G  # noqa: E402
from replay.clock import make_clock  # noqa: E402
from replay.progress import bad_position_mask  # noqa: E402
from replay.source import ROOT, SkipRace, load_race  # noqa: E402

SCHEMA = 1
OUT = ROOT / "app" / "public" / "data" / "drive"
MODEL = Path(__file__).resolve().parent / "drive" / "assume.json"
HEALTH = ROOT / "data" / "cache" / "drive_health"  # git-ignored
ALWAYS = ["2023_16"]
HALF = 6.0  # assumed half width, metres, where nothing was measured
HALF_STREET = 5.0
STREET = {"Baku", "Monaco", "Jeddah", "Marina Bay", "Las Vegas", "Miami"}
WET = {"INTERMEDIATE", "WET"}


def replay_json(race_id: str) -> dict:
    p = REPLAY / race_id / "race.json"
    if not p.exists():
        raise SkipRace("not in the replay export")
    return json.loads(p.read_text())


def side_model() -> np.ndarray | None:
    return np.array(json.loads(MODEL.read_text())["weights"]) if MODEL.exists() else None


def clean(rows: list[dict]) -> list[dict]:
    """Laps that may be a ghost: timed, not the first, no pit lane, not deleted."""
    return [q for q in rows if q["lap"] > 1 and q["timeS"] and not q["pitIn"] and not q["pitOut"] and not q["deleted"]]


@lru_cache(maxsize=1)
def pick_races() -> tuple[str, ...]:
    """The most recent dry race for each layout driven since 2020. Two races share a layout when their racing lines agree to
    about 15 m."""
    seen: dict[str, list[np.ndarray]] = {}
    out: list[str] = []
    ids = sorted((p.parent.name for p in REPLAY.glob("202[0-9]_*/race.json")), key=lambda s: tuple(int(v) for v in s.split("_")), reverse=True)
    wet = []
    queue = list(ids)
    for rid in queue:
        r = replay_json(rid)
        laps = sorted(clean(r["laps"]), key=lambda q: q["timeS"])
        if len(laps) < 50:
            continue
        if laps[0]["compound"] in WET and rid not in wet:
            wet.append(rid)
            queue.append(rid)  # again at the end, for a circuit that has no dry race
            continue
        p = np.array(r["track"]["centerline"]).reshape(-1, 3)[:, :2]
        place = seen.setdefault(G.location(r["circuit"]), [])
        if any(_apart(p, q) < 15 for q in place):
            continue
        place.append(p)
        out.append(rid)
    return tuple(sorted({*out, *ALWAYS}, key=lambda s: tuple(int(v) for v in s.split("_"))))


def _apart(p: np.ndarray, q: np.ndarray) -> float:
    """How far two closed lines of even points differ, once one is laid on the other: the source moves its origin between
    seasons (Suzuka by 31 m, Sao Paulo by 317 m), and Lusail its start line. The furthest 1 % is left out: one race's
    line can have a fault, a new corner is longer than that."""
    n = 512
    a, b = (np.interp(np.arange(4 * n) * len(v) / (4 * n), np.arange(len(v)), v[:, 0], period=len(v))
            + 1j * np.interp(np.arange(4 * n) * len(v) / (4 * n), np.arange(len(v)), v[:, 1], period=len(v)) for v in (p, q))
    a = a[::4]
    A, B = a - a.mean(), b[::4] - b.mean()
    shift = int(np.argmax(np.abs(np.fft.ifft(np.fft.fft(B) * np.conj(np.fft.fft(A))))))
    i, e = (np.arange(n) + shift) % n * 4, np.zeros(n)
    for _ in range(12):
        w = 1 / (1 + (e / 5) ** 2) ** 2
        ma, mb = np.average(a, weights=w), np.average(b[i], weights=w)
        turn = np.sum(w * np.conj(a - ma) * (b[i] - mb))
        d = np.abs(((a - ma) * turn / abs(turn) + mb)[:, None] - b[None])
        i, e = d.argmin(1), d.min(1)
    return float(max(np.percentile(e, 99), np.percentile(d.min(0), 99)))


def r2(a, nd: int) -> list[float]:
    return [round(float(v), nd) for v in np.ravel(a)]


def place_of(r) -> str:
    return G.location(r.location)


def load(race_id: str):
    r = load_race(race_id)
    if r.season <= G.OLD_FEED:
        raise SkipRace("positions before 2020 are distorted along the track")
    c = make_clock(r)
    geo = G.build(r, c)
    if geo.borrowed:
        raise SkipRace("no track of its own")
    return r, c, geo


def surveyed(r, geo) -> tuple[survey.Road | None, float | None]:
    name = survey.FILES.get(place_of(r))
    csv = survey.read(name) if name else None
    if csv is None:
        return None, None
    total = np.hypot(*np.diff(np.vstack([csv, csv[:1]])[:, :2], axis=0).T).sum()
    if abs(total / geo.line.length - 1) > 0.08:  # another layout altogether, such as Sakhir's outer loop
        return None, None
    return survey.place(csv, geo.line)


def ghost_laps(r) -> dict[str, list]:
    """Per driver, clean green laps, fastest first."""
    L = r.laps
    ok = L[(L.LapNumber > 1) & L.LapTime.notna() & L.Time.notna() & L.PitInTime.isna() & L.PitOutTime.isna() & (L.Deleted != True)  # noqa: E712
           & (L.TrackStatus.astype(str) == "1") & ((L.Time - L.LapStartTime - L.LapTime).abs() < 0.05)]
    return {d: list(g.sort_values("LapTime").head(4).itertuples()) for d, g in ok.groupby("Driver")}


def ride_line(r, b, line, good, laps_of, c, late):
    """The reference line eased for the speeds of the fastest laps, and by how much it moved."""
    v = []
    for q in sorted((q for laps in laps_of.values() for q in laps[:1]), key=lambda q: q.LapTime)[:8]:
        g = ghost.rebuild(r.ch[q.Driver], good[q.Driver], line, q.LapStartTime - c.lap_late, q.LapTime, late) if q.Driver in good else None
        if g:
            v.append(np.interp(np.arange(line.n) * line.step, g["u"], g["v"]))
        if len(v) == 3:
            break
    if not v:
        raise SkipRace("no clean lap could be rebuilt")
    n = len(b.p)
    at = lambda a: np.interp(b.s_of_u, np.arange(n) * b.length / n, a, period=b.length)  # noqa: E731
    e = path.ease(line, np.median(v, 0), at(b.left) + b.lat_of_u, at(b.right) - b.lat_of_u)
    return path.follow(b, path.moved(line, e)), e


def export_race(race_id: str, out: Path = OUT) -> dict:
    began = time.time()
    rep = replay_json(race_id)
    r, c, geo = load(race_id)
    line = geo.line
    sv, scale = surveyed(r, geo)
    half = HALF_STREET if place_of(r) in STREET else HALF
    b = road.build(line, sv, half, side_model())
    t = rep["track"]
    k = line.length / t["lengthM"]
    to_s = lambda u: round(float(road.s_at(b, line, u * k) % b.length), 1)  # noqa: E731
    drivers = {d["code"]: d for d in rep["drivers"]}

    good = {d: ~bad_position_mask(ch) for d, ch in r.ch.items()}
    late, _ = C.measure_car_late(r, geo, c, good)
    laps_of = ghost_laps(r)
    ride, eased = ride_line(r, b, line, good, laps_of, c, late)
    b.notes["eased_max"], b.notes["eased_p95"] = round(float(np.abs(eased).max()), 1), round(float(np.percentile(np.abs(eased), 95)), 1)
    ridden = replace(b, s_of_u=ride[1], lat_of_u=ride[2])
    tmp = out / f".tmp-{race_id}"
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "ghost").mkdir(parents=True)
    infos, stats, left_out = [], {}, []
    best = min((q[0].LapTime for q in laps_of.values() if q), default=np.inf)
    for d, laps in laps_of.items():
        ch = r.ch.get(d)
        if d not in drivers or ch is None or not len(ch.pt) or len(ch.ct) < 100 or laps[0].LapTime > 1.07 * best:
            left_out.append(d)
            continue
        g = q = None
        for q in laps:
            if q.LapTime > laps[0].LapTime * 1.02:
                break
            g = ghost.rebuild(ch, good[d], ride[0], q.LapStartTime - c.lap_late, q.LapTime, late)
            if g:
                break
        if not g:
            left_out.append(d)
            continue
        sect = [q.Sector1Time, q.Sector2Time, q.Sector3Time]
        info = dict(driver=d, name=drivers[d]["name"], team=drivers[d]["team"], color=drivers[d]["color"], lap=int(q.LapNumber), timeS=round(float(q.LapTime), 3),
                    sectors=r2(sect, 3) if np.isfinite(sect).all() else None, compound=q.Compound)
        s = road.s_at(ridden, ride[0], g["u"])
        s = s - s[0]
        lat = road.lat_at(ridden, ride[0], g["u"])
        file = dict(schema=SCHEMA, **info, hz=ghost.HZ, s=r2(s, 3), lat=r2(lat, 3), v=r2(g["v"], 2), throttle=r2(np.clip(g["throttle"], 0, 1), 2),
                    brake=g["brake"].tolist(), gear=g["gear"].tolist(), drs=g["drs"].tolist())
        (tmp / "ghost" / f"{d}.json").write_text(json.dumps(file, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
        infos.append(info)
        stats[d] = {q: round(g[q], 3) for q in ("speed_rms", "place_rms", "place_max", "ratio", "off_line")}
    if not infos:
        raise SkipRace("no clean lap could be rebuilt")
    infos.sort(key=lambda q: q["timeS"])
    corners = sorted((dict(q, s=to_s(q["s"])) for q in t["corners"]), key=lambda q: q["s"])
    file = dict(
        schema=SCHEMA, raceId=race_id, name=rep["name"], circuit=rep["circuit"], season=rep["season"],
        track=dict(centerline=r2(b.p, 2), lengthM=round(b.length, 2), rotationDeg=t["rotationDeg"], corners=corners, pitLane=t["pitLane"],
                   sectorS=[to_s(v) for v in t["sectorS"]] if t["sectorS"] else None,
                   drsZones=[dict(startS=to_s(z["startS"]), endS=to_s(z["endS"])) for z in t["drsZones"]]),
        widths=dict(left=r2(b.left, 2), right=r2(b.right, 2)), widthSource=b.source, racingLine=r2(road.racing_line(ridden), 2), ghosts=infos)
    (tmp / "track.json").write_text(json.dumps(file, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    named = tmp.with_name(race_id)
    bad, nums = K.check_race(tmp, race_id)
    health = dict(race=race_id, circuit=rep["circuit"], source=b.source, scale=scale, length=round(b.length, 1), line_length=round(line.length, 1),
                  notes=b.notes, car_late=round(late, 3), left_out=left_out, errors=bad, rebuild=stats, **nums,
                  mb=sum(f.stat().st_size for f in tmp.rglob("*.json")) / 1e6, secs=round(time.time() - began, 1))
    if out == OUT:
        HEALTH.mkdir(parents=True, exist_ok=True)
        (HEALTH / f"{race_id}.json").write_text(json.dumps(health, indent=1, default=float))
    if bad:
        raise SkipRace("failed its checks: " + "; ".join(bad[:6]) + f"  (left in {tmp})")
    old = out / f".old-{race_id}"
    shutil.rmtree(old, ignore_errors=True)
    if named.exists():
        named.rename(old)
    tmp.rename(named)
    shutil.rmtree(old, ignore_errors=True)
    return health


def build_index(out: Path = OUT) -> int:
    rows = []
    for p in sorted(out.glob("[0-9]*/track.json"), key=lambda p: tuple(int(v) for v in p.parent.name.split("_"))):
        t = json.loads(p.read_text())
        rep = replay_json(t["raceId"])
        g = t["ghosts"][0]
        rows.append(dict(
            raceId=t["raceId"], season=t["season"], name=t["name"], circuit=t["circuit"], country=rep["country"], lengthM=t["track"]["lengthM"],
            outline=outline_path(np.array(t["track"]["centerline"]).reshape(-1, 3), t["track"]["rotationDeg"]), widths=t["widthSource"],
            best={k: g[k] for k in ("driver", "name", "color", "timeS")}))
    tmp = out / ".index.json.tmp"
    tmp.write_text(json.dumps(dict(schema=SCHEMA, tracks=rows), ensure_ascii=False, separators=(",", ":")))
    tmp.replace(out / "index.json")
    return len(rows)


def shares(race_id: str) -> tuple | None:
    """For --fit: the racing line and the car's measured share of the half width, where the survey fits."""
    r, _, geo = load(race_id)
    sv, _ = surveyed(r, geo)
    if sv is None:
        return None
    b = road.build(geo.line, sv, HALF)
    if b.notes.get("estimated_pct", 0) > 15:
        return None
    n = len(b.p)
    wl, wr = (np.interp(b.s_of_u, np.arange(n) * b.length / n, v, period=b.length) for v in (b.left, b.right))
    return geo.line, np.clip((-b.lat_of_u - (wl - wr) / 2) / np.maximum((wl + wr) / 2 - survey.CAR_HALF, 1), -1.1, 1.1)


def fit_model() -> None:
    got = {}
    for rid in pick_races():
        if G.location(replay_json(rid)["circuit"]) in survey.FILES:
            try:
                q = shares(rid)
            except SkipRace:
                continue
            if q:
                got[rid] = q
    err, base = [], []
    for rid in got:  # each circuit predicted from the others
        m = assume.fit([v for k, v in got.items() if k != rid])
        line, y = got[rid]
        e = y - assume.car_side(line, m)
        err.append(float(np.sqrt(np.mean(e**2))))
        base.append(float(np.sqrt(np.mean(y**2))))
        print(f"{rid:>8}  share error {err[-1]:.2f} (cars in the middle: {base[-1]:.2f})")
    w = assume.fit(list(got.values()))
    MODEL.write_text(json.dumps(dict(races=list(got), step=assume.STEP, reach=assume.REACH, rms=round(float(np.mean(err)), 3),
                                     rms_if_middle=round(float(np.mean(base)), 3), weights=r2(w, 4)), indent=1) + "\n")


def summary(h: dict) -> str:
    q = h["ghosts"].values()
    return (f"{h['race']:>8}  ok  {h['circuit']}  {h['source']}  scale {h['scale'] or 0:.4f}  length {h['length']}  width {h['width']:.1f}  inside {h['inside']:.1f}% (least room {h['room_min']:.1f} m)"
            f"  ghosts {len(q)}  side g {max(v['side_g'] for v in q):.1f}  brake g {max(v['brake_g'] for v in q):.1f}  pull g {max(v['power_g'] for v in q):.1f}  v diff {max(v['speed_diff'] for v in q):.2f}"
            f"  speed rms {np.median([v['speed_rms'] for v in h['rebuild'].values()]):.2f} m/s  place rms {np.median([v['place_rms'] for v in h['rebuild'].values()]):.1f} m"
            f"  {h['mb']:.2f} MB  {h['secs']} s  left out {h['left_out']}  {h['notes']}")


def worker(race_id: str) -> tuple[str, str, str]:
    try:
        return race_id, "ok", summary(export_race(race_id))
    except SkipRace as e:
        return race_id, "skip", f"{race_id:>8}  SKIPPED  {e}"
    except Exception as e:  # one bad race must not stop the rest
        return race_id, "fail", f"{race_id:>8}  FAILED  {type(e).__name__}: {e}\n{traceback.format_exc(limit=-4)}"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--race", action="append", help="race id such as 2023_16; can be repeated")
    ap.add_argument("--all", action="store_true", help="the most recent dry race of each layout since 2020, and 2023_16")
    ap.add_argument("--jobs", type=int, default=1, help="parallel races, at most 3")
    ap.add_argument("--check", action="store_true", help="validate the exported files and exit")
    ap.add_argument("--fit", action="store_true", help="refit where cars drive on an unmeasured road, and exit")
    a = ap.parse_args(argv)
    if a.fit:
        fit_model()
        return 0
    if a.check:
        ids = a.race or sorted((p.parent.name for p in OUT.glob("[0-9]*/track.json")), key=lambda s: tuple(int(v) for v in s.split("_")))
        bad = 0
        for rid in ids:
            errs, n = K.check_race(OUT / rid)
            bad += bool(errs)
            print(f"{rid:>8}  {'BAD' if errs else 'ok '}  inside {n.get('inside', 0):.1f}%  ghosts {len(n.get('ghosts', {}))}  " + "; ".join(errs))
        errs = K.check_index(OUT)
        print("   index ", "; ".join(errs) or "ok")
        return 1 if bad or errs else 0
    ids = list(dict.fromkeys(list(a.race or []) + (list(pick_races()) if a.all else [])))
    if not ids:
        ap.error("give --race, --all, --check or --fit")
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = max(1, min(3, a.jobs, len(ids)))
    failed = 0
    if jobs > 1:
        with mp.get_context("spawn").Pool(jobs, maxtasksperchild=8) as pool:
            for _, state, msg in pool.imap_unordered(worker, ids):
                failed += state != "ok"
                print(msg, flush=True)
    else:
        for rid in ids:
            _, state, msg = worker(rid)
            failed += state != "ok"
            print(msg, flush=True)
    print(f"index.json: {build_index()} tracks")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
