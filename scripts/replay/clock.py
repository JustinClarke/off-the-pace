"""The race clock: when the lights went out, and how the source clocks sit against each other.

Evidence for t = 0, per race:
  started   session_status 'Started' (LapStartTime of lap 1 is the same number)
  lap1      time of the first line crossing minus the official lap 1 time
  launch    last moment the cars read zero speed before the launch
The timing stamps in laps.Time run about 0.2 s late against the other clocks: lap 1 and the winner's official race time both
show it, in every season. They are moved back by that amount.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .source import Race

LAP_LATE = 0.2


@dataclass
class Clock:
    t0: float  # lights out, session seconds
    lap_late: float  # subtract from laps.* session times
    source: str
    started: float
    lap1: float  # lap 1 candidate minus started
    launch: float | None  # median launch minus t0
    launch_n: int
    standing: bool


def launch_times(r: Race, ref: float, window: float = 45.0) -> np.ndarray:
    """For each car: the last zero-speed sample before it passes 100 km/h within 7 s, after at least 3 s at rest."""
    out = []
    for ch in r.ch.values():
        if len(ch.ct) < 50:
            continue
        m = (ch.ct > ref - window) & (ch.ct < ref + window)
        t, v = ch.ct[m], ch.car["speed"][m]
        best = None
        for k in np.flatnonzero(v <= 2):
            after = v[(t > t[k]) & (t < t[k] + 7)]
            before = v[(t <= t[k]) & (t > t[k] - 3)]
            if len(after) and after.max() > 100 and before.max() <= 2 and t[k] - t[0] > 3:
                best = t[k]
        if best is not None:
            out.append(best)
    return np.array(out)


def pick_lights_out(started: float, lap1: float, launch: np.ndarray) -> tuple[float, str]:
    """Choose t = 0. lap1 is already corrected for the late stamps; launch holds per-car last-zero times."""
    if not np.isfinite(lap1) or abs(lap1 - started) <= 0.2:
        return started, "started"
    if len(launch) >= 8:
        m = float(np.median(launch)) - 0.35  # a car reads its last zero 0.1 to 0.7 s after lights out
        return (lap1, "lap1") if abs(m - lap1) < abs(m - started) else (started, "started")
    return lap1, "lap1"


def make_clock(r: Race) -> Clock:
    l1 = r.laps[r.laps.LapNumber == 1]
    started = float(l1.LapStartTime.median())
    raw = float((l1.Time - l1.LapTime).median())
    launch = launch_times(r, started)
    t0, src = pick_lights_out(started, raw - LAP_LATE, launch)
    late = raw - t0
    late = late if 0.0 <= late <= 0.4 else LAP_LATE
    n = len(launch)
    med = float(np.median(launch) - t0) if n >= 5 else None
    return Clock(t0, late, src, started, raw - LAP_LATE - started, med, n, n >= 8 and med is not None and abs(med) < 2.5)
