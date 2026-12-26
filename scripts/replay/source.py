"""Read one race from Bronze. All times come back as float seconds of session time."""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
BRONZE = ROOT / "data" / "bronze"

WET = {"INTERMEDIATE", "WET"}
COMPOUNDS = {"SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET", "HYPERSOFT", "ULTRASOFT", "SUPERSOFT"}


class SkipRace(Exception):
    """The race cannot be exported; the message says why in plain words."""


def _secs(col: pd.Series) -> np.ndarray:
    return col.dt.total_seconds().to_numpy(dtype=float)


def _slug(name: str) -> str:
    return name.strip().lower().replace(" ", "_")


@lru_cache(maxsize=16)
def schedule(season: int, bronze: Path = BRONZE) -> pd.DataFrame:
    s = pd.read_parquet(bronze / "schedule" / f"season={season}" / "schedule.parquet")
    s = s[s.RoundNumber > 0].copy()
    s["slug"] = s.EventName.map(_slug)
    return s


def all_race_ids(season: int | None = None) -> list[str]:
    seasons = [season] if season else range(2018, 2026)
    return [f"{y}_{r}" for y in seasons for r in sorted(schedule(y).RoundNumber.astype(int))]


@dataclass
class Channel:
    """One driver's raw samples. pos_ok is False where the source sent its (0, 0) or parked placeholder."""

    pt: np.ndarray
    x: np.ndarray  # metres
    y: np.ndarray
    z: np.ndarray
    ct: np.ndarray
    car: dict[str, np.ndarray] = field(default_factory=dict)


@dataclass
class Race:
    race_id: str
    season: int
    round: int
    slug: str
    name: str
    location: str
    country: str
    date: str
    laps: pd.DataFrame
    results: pd.DataFrame
    messages: pd.DataFrame
    track_status: pd.DataFrame
    session_status: pd.DataFrame
    weather: pd.DataFrame
    corners: pd.DataFrame
    rotation: float
    total_laps: int
    scheduled_laps: int
    t0_date: pd.Timestamp | None
    ch: dict[str, Channel]


def _race_file(table: str, season: int, slug: str) -> pd.DataFrame | None:
    # race files sit directly in race=<slug>/; session=Q/ holds qualifying
    files = sorted((BRONZE / table / f"season={season}" / f"race={slug}").glob("*.parquet"))
    if not files:
        return None
    df = pd.read_parquet(files[0])
    if "session_type" in df.columns:
        df = df[df.session_type.isin(["R", "Race"]) | df.session_type.isna()]
    return df


def drop_frozen(t: np.ndarray, car: dict[str, np.ndarray], hold: float = 5.0) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Removes stretches where the feed repeats one moving reading (same speed and engine speed for seconds on end).

    A repeat that runs to the end of the file is a car whose feed died: it is kept as standing still from there.
    """
    if len(t) < 3:
        return t, car
    same = np.r_[False, (np.diff(car["speed"]) == 0) & (np.diff(car["rpm"]) == 0)]
    a = np.flatnonzero(~same)
    b = np.r_[a[1:], len(t)]
    keep = np.ones(len(t), bool)
    car = {k: v.copy() for k, v in car.items()}
    for i, j in zip(a, b):
        if car["speed"][i] > 5 and t[j - 1] - t[i] > hold:
            if j == len(t):
                car["speed"][i + 1 :], car["rpm"][i + 1 :] = 0, 0
            else:
                keep[i + 1 : j - 1] = False
    return t[keep], {k: v[keep] for k, v in car.items()}


def load_channel(season: int, slug: str, number: str) -> Channel:
    e = np.empty(0)
    pt = x = y = z = ct = e
    car: dict[str, np.ndarray] = {}
    p = BRONZE / "pos_data" / f"season={season}" / f"race={slug}" / f"driver={number}" / "pos_data.parquet"
    if p.exists():
        d = pd.read_parquet(p, columns=["SessionTime", "X", "Y", "Z"]).dropna()
        t = _secs(d.SessionTime)
        o = np.argsort(t, kind="stable")
        o = o[np.r_[True, np.diff(t[o]) > 1e-6]] if len(o) else o
        pt, x, y, z = t[o], d.X.to_numpy()[o] / 10, d.Y.to_numpy()[o] / 10, d.Z.to_numpy()[o] / 10
    c = BRONZE / "telemetry_full" / f"season={season}" / f"race={slug}" / f"driver={number}" / "car_data.parquet"
    if c.exists():
        d = pd.read_parquet(c, columns=["SessionTime", "Speed", "RPM", "nGear", "Throttle", "Brake", "DRS"])
        d = d[d.SessionTime.notna() & d.Speed.notna()]
        t = _secs(d.SessionTime)
        o = np.argsort(t, kind="stable")
        o = o[np.r_[True, np.diff(t[o]) > 1e-6]] if len(o) else o
        ct = t[o]
        for k, src in dict(speed="Speed", rpm="RPM", gear="nGear", throttle="Throttle", brake="Brake", drs="DRS").items():
            car[k] = d[src].to_numpy(dtype=float)[o]
        ct, car = drop_frozen(ct, car)
    return Channel(pt, x, y, z, ct, car)


def load_race(race_id: str, channels: bool = True) -> Race:
    season, rnd = (int(v) for v in race_id.split("_"))
    row = schedule(season)
    row = row[row.RoundNumber == rnd]
    if row.empty:
        raise SkipRace(f"no round {rnd} in the {season} schedule")
    row = row.iloc[0]
    slug = row.slug
    laps = _race_file("laps", season, slug)
    if laps is None or laps.empty:
        raise SkipRace("no lap data in the source")
    if str(laps.race_id.iloc[0]) != race_id:
        raise SkipRace(f"schedule says {slug} but its laps are {laps.race_id.iloc[0]}")
    res = _race_file("results", season, slug)
    if res is None or res.empty:
        raise SkipRace("no results in the source")

    laps = laps.copy()
    for c in ["Time", "LapTime", "PitOutTime", "PitInTime", "Sector1Time", "Sector2Time", "Sector3Time",
              "Sector1SessionTime", "Sector2SessionTime", "Sector3SessionTime", "LapStartTime"]:
        laps[c] = _secs(laps[c])
    laps["LapNumber"] = laps.LapNumber.astype(int)
    laps["DriverNumber"] = laps.DriverNumber.astype(str)
    laps["Compound"] = laps.Compound.map(lambda v: str(v).upper() if str(v).upper() in COMPOUNDS else None)
    laps = laps.sort_values(["Driver", "LapNumber"]).drop_duplicates(["Driver", "LapNumber"]).reset_index(drop=True)

    res = res.copy()
    res["DriverNumber"] = res.DriverNumber.astype(str)

    def table(name: str, cols: list[str]) -> pd.DataFrame:
        d = _race_file(name, season, slug)
        return d.reset_index(drop=True) if d is not None else pd.DataFrame(columns=cols)

    info = _race_file("session_info", season, slug)
    marks = _race_file("circuit_markers", season, slug)
    corners = marks[marks.marker_type == "corner"] if marks is not None else pd.DataFrame(columns=["X", "Y", "Number", "Letter"])
    total = scheduled = int(laps.LapNumber.max())
    if info is not None and len(info) and pd.notna(info.total_laps.iloc[0]):
        scheduled = int(info.total_laps.iloc[0])
        total = min(scheduled, total)
    return Race(
        race_id=race_id, season=season, round=rnd, slug=slug, name=str(row.EventName), location=str(row.Location),
        country=str(row.Country), date=str(pd.Timestamp(row.EventDate).date()), laps=laps, results=res,
        messages=table("race_control", ["session_time_corrected_s"]),
        track_status=table("track_status", ["session_time_s", "Status"]),
        session_status=table("session_status", ["session_time_s", "Status"]),
        weather=table("weather", ["session_time_s"]),
        corners=corners, rotation=float(marks.rotation_deg.iloc[0]) if marks is not None and len(marks) else 0.0,
        total_laps=int(total), scheduled_laps=scheduled,
        t0_date=pd.Timestamp(info.t0_date.iloc[0]) if info is not None and len(info) and pd.notna(info.t0_date.iloc[0]) else None,
        ch={r.Abbreviation: load_channel(season, slug, r.DriverNumber) for r in res.itertuples()} if channels else {},
    )
