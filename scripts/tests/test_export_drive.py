"""The time-trial exporter's pure functions, on small made-up inputs. No race data is read."""

import json

import numpy as np
import pytest

import export_drive as X
from drive import check, ghost, path, road, survey
from replay.track import Line, closed_resample


def oval(straight=600.0, radius=60.0) -> Line:
    """Driven anticlockwise, so every bend turns left."""
    a = np.linspace(-np.pi / 2, np.pi / 2, 40)
    right = np.c_[straight / 2 + radius * np.cos(a), radius * np.sin(a)]
    p = np.vstack([right, -right])
    return closed_resample(np.c_[p, np.linspace(0, 1, len(p))])


def road_round(line: Line, half=6.0) -> survey.Road:
    return survey.Road(Line(np.c_[line.p[:, :2], np.zeros(line.n)], line.length), np.full(line.n, half), np.full(line.n, half))


def shifted(line: Line, left: np.ndarray) -> Line:
    q = line.p.copy()
    q[:, :2] += line.normal_at(np.arange(line.n) * line.step) * left[:, None]
    return closed_resample(q)


def test_survey_is_laid_back_on_the_race_whatever_its_frame():
    line = oval()
    line = shifted(line, 2 * np.sin(np.arange(line.n) / line.n * 6 * np.pi) + 1.5 * (line.p[:, 0] > 200))
    turn = 1.01 * np.exp(0.7j)
    z = (line.p[::5, 0] + 1j * line.p[::5, 1]) * turn + (300 - 80j)
    csv = np.roll(np.c_[z.real, z.imag, np.full((len(z), 2), 6.0)], 37, axis=0)
    placed, scale = survey.place(csv, line)
    assert scale == pytest.approx(1 / 1.01, abs=0.002)
    _, d = survey.match(line, placed.line)
    assert np.abs(d).max() < 1


def test_road_starts_at_the_start_line_and_right_is_positive():
    line = shifted(oval(), np.full(oval().n, -2.0))  # the cars drive 2 m right of the middle
    b = road.build(line, road_round(oval()), 6.0)
    assert b.source == "surveyed"
    assert b.lat_of_u == pytest.approx(np.full(line.n, 2.0), abs=0.3)
    assert b.s_of_u[0] == pytest.approx(0, abs=0.01)
    assert np.hypot(*(b.p[0, :2] - line.p[0, :2])) == pytest.approx(2, abs=0.1)
    assert np.hypot(*np.diff(b.p[:, :2], axis=0).T) == pytest.approx(5, abs=0.1)
    assert (np.diff(b.s_of_u) > 0).all()


def test_a_corner_rebuilt_since_the_survey_is_estimated_and_the_rest_kept():
    base = oval()
    s = np.arange(base.n) * base.step
    line = shifted(base, 20 * np.exp(-(((s - 300) / 40) ** 2)))
    b = road.build(line, road_round(base, 5.0), 6.0)
    assert b.source == "part-surveyed"
    assert np.abs(b.lat_of_u).max() < 5
    assert np.median(b.left) == pytest.approx(5, abs=0.05)
    assert b.notes["estimated_pct"] < 30


def test_no_survey_gives_the_assumed_width():
    b = road.build(oval(), None, 5.0)
    assert b.source == "estimated"
    assert b.left == pytest.approx(np.full(len(b.p), 5.0))


def test_a_small_misfit_slides_the_survey_without_a_kink():
    n = 200
    over = np.full(n, -4.0)
    over[90:110] = 2.0
    x = road.nudge(10.0, over, np.full(n, -4.0))
    assert x[100] == pytest.approx(2, abs=0.4)
    assert abs(x[0]) < 0.3
    assert np.abs(np.diff(x, 2)).max() < 0.5


def test_lap_is_rebuilt_from_noisy_samples_and_hits_the_line_on_time():
    rng = np.random.default_rng(1)
    T, t = 80.0, np.arange(0, 80.001, 0.001)
    v = 55 + 25 * np.sin(t / 5)
    u = np.r_[0, np.cumsum((v[1:] + v[:-1]) / 2 * 0.001)]
    tv, tp = np.arange(0.1, T, 0.27), np.arange(0.2, T, 0.26)
    x = ghost.solve(tv, np.round(np.interp(tv, t, v) * 3.6) / 3.6, tp, np.interp(tp, t, u) + rng.normal(0, 4, len(tp)), T, u[-1])
    x = x[ghost.PAD : ghost.PAD + int(T * ghost.HZ) + 1]
    grid = np.arange(len(x)) / ghost.HZ
    assert x[0] == pytest.approx(0, abs=1e-6) and x[-1] == pytest.approx(u[-1], abs=1e-6)
    assert np.abs(x - np.interp(grid, t, u)).max() < 2
    assert np.abs(np.gradient(x, 1 / ghost.HZ) - np.interp(grid, t, v))[1:-1].max() < 1.5


def test_line_too_sharp_for_the_speed_is_eased_inside_the_road():
    line = oval(radius=60)
    v = np.full(line.n, 58.0)  # 5.7 g on the bend as drawn
    e = path.ease(line, v, np.full(line.n, 6.0), np.full(line.n, 6.0))
    before = np.abs(road.curvature(line.p, line.step)).max() * v[0] ** 2
    after = np.abs(road.curvature(path.moved(line, e).p, line.step)).max() * v[0] ** 2
    assert after < 0.95 * before
    assert np.abs(e).max() < 6 - path.EDGE + 0.1


def test_clean_laps_leave_out_pits_first_lap_and_deleted():
    ok = dict(lap=5, timeS=90.0, pitIn=False, pitOut=False, deleted=False)
    rows = [ok, {**ok, "lap": 1}, {**ok, "pitIn": True}, {**ok, "pitOut": True}, {**ok, "deleted": True}, {**ok, "timeS": None}]
    assert X.clean(rows) == [ok]


def test_layouts_compare_by_shape_not_by_origin_or_start():
    p = oval().p[::5, :2]
    moved = np.roll(p, 30, axis=0) + [300, -100]
    assert X._apart(p, moved) < 1.5
    q = p.copy()
    q[20:40, 1] += 40 * np.sin(np.linspace(0, np.pi, 20))
    assert X._apart(p, q) > 15


@pytest.fixture
def files(tmp_path):
    line = oval()
    b = road.build(line, None, 6.0)
    T = 40.0
    n = int(T * 25) + 1
    s = np.linspace(0, b.length, n)
    info = dict(driver="AAA", name="A", team="T", color="#ffffff", lap=2, timeS=T, sectors=None, compound=None)
    x = [round(float(v), 3) for v in s]
    g = dict(schema=1, **info, hz=25, s=x, lat=[0.0] * n, v=[b.length / T] * n, throttle=[1.0] * n, brake=[0] * n, gear=[8] * n, drs=[0] * n)
    t = dict(schema=1, raceId="2099_1", name="", circuit="", season=2099, widthSource="estimated", racingLine=[0.0] * len(b.p), ghosts=[info],
             widths=dict(left=b.left.tolist(), right=b.right.tolist()),
             track=dict(centerline=b.p.ravel().tolist(), lengthM=b.length, rotationDeg=0, corners=[], pitLane=None, sectorS=None, drsZones=[]))
    d = tmp_path / "2099_1"
    (d / "ghost").mkdir(parents=True)

    def write():
        (d / "track.json").write_text(json.dumps(t))
        (d / "ghost" / "AAA.json").write_text(json.dumps(g))
        return check.check_race(d)[0]

    return t, g, write


def test_check_passes_a_good_race(files):
    assert files[2]() == []


@pytest.mark.parametrize("spoil, says", [
    (lambda t, g: g["s"].__setitem__(10, g["s"][9]), "does not rise"),
    (lambda t, g: g.__setitem__("lat", [9.0] * len(g["lat"])), "leaves the road"),
    (lambda t, g: g.__setitem__("v", [v + 5 for v in g["v"]]), "path speed"),
    (lambda t, g: t["widths"]["left"].pop(), "one number per point"),
    (lambda t, g: g["s"].__setitem__(-1, g["s"][-1] + 3), "from the line"),
])
def test_check_catches(files, spoil, says):
    t, g, write = files
    spoil(t, g)
    assert any(says in b for b in write())
