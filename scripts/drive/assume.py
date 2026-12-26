"""Where on an unmeasured road the cars drive. Learnt from the circuits that were surveyed: a car's place across the road there,
as a share of the half width, is fitted from the bends before and after it."""

from __future__ import annotations

import numpy as np
from replay.track import Line
from scipy.ndimage import gaussian_filter1d

STEP = 10.0
REACH = 200.0
BOLD = 1.5  # a fit plays safe and keeps to the middle; real cars use the road
LAGS = np.arange(-REACH, REACH + 1, STEP)


def bends(line: Line) -> np.ndarray:
    """Curvature every STEP metres, + = left."""
    from .road import curvature

    k = curvature(line.p, line.step, 5)
    n = int(round(line.length / STEP))
    k = gaussian_filter1d(np.interp(np.arange(n) * line.length / n, np.arange(line.n) * line.step, k, period=line.length), 0.7, mode="wrap")
    return k


def features(line: Line) -> np.ndarray:
    k = bends(line)
    # squashed at two scales, so that a hairpin does not count twenty times a fast bend
    return np.hstack([np.stack([np.roll(np.tanh(k * c), -int(round(v / STEP))) for v in LAGS], 1) for c in (50, 400)])


def car_side(line: Line, model: np.ndarray | None) -> np.ndarray:
    """-1..1 at every point of the line: share of the free half width the car is LEFT of the middle."""
    if model is None:
        return np.zeros(line.n)
    v = np.clip(features(line) @ model * BOLD, -1, 1)
    return np.interp(np.arange(line.n) * line.step, np.arange(len(v)) * line.length / len(v), v, period=line.length)


def fit(samples: list[tuple[Line, np.ndarray]], ridge: float = 8.0) -> np.ndarray:
    """samples: a racing line and, per point, the measured share. Left and right are treated alike (no constant term)."""
    A, y = [], []
    for line, share in samples:
        F = features(line)
        A.append(F)
        y.append(np.interp(np.arange(len(F)) * line.length / len(F), np.arange(line.n) * line.step, share, period=line.length))
    A, y = np.vstack(A), np.concatenate(y)
    return np.linalg.solve(A.T @ A + ridge * np.eye(A.shape[1]), A.T @ y)
