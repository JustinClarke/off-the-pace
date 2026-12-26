"""The replay exporter's pure functions, on small made-up inputs. No race data is read."""

import numpy as np
import pandas as pd
import pytest

import export_replay as X
from replay import cars as C
from replay import check as K
from replay import story as S
from replay.clock import pick_lights_out
from replay.progress import Anchors, predict
from replay.track import closed_resample, project


def test_predict_is_exact_at_each_crossing_and_extends_past_both_ends():
    # 50 m/s throughout; laps end at 100 s and 200 s
    a = Anchors(np.array([1.0, 2.0]), np.array([100.0, 200.0]))
    t = np.array([0.0, 100.0, 150.0, 200.0, 210.0])
    u = predict(t, t * 50, a, a.t * 50, 5000.0)
    assert u == pytest.approx([0, 1, 1.5, 2, 2.1])


def test_predict_uses_time_when_the_car_data_shows_no_distance():
    a = Anchors(np.array([1.0, 2.0]), np.array([100.0, 200.0]))
    assert predict(np.array([125.0]), np.array([5000.0]), a, np.array([5000.0, 5000.0]), 5000.0) == pytest.approx([1.25])


def test_pit_crossing_error_stays_inside_the_pit_visit():
    t = np.array([0.0, 50.0, 100.0, 115.0, 150.0, 200.0])
    got = C.spread_errors(t, np.array([100.0, 200.0]), np.array([0.02, 0.001]), [(85.0, 115.0), None])
    assert got == pytest.approx([0.001, 0.001, 0.02, 0.001, 0.001, 0.001])  # the grid (t = 0) is not moved by a stop on lap 1


def test_first_lap_error_is_not_carried_back_to_the_grid():
    got = C.spread_errors(np.array([-30.0, 0.0, 50.0, 100.0, 150.0]), np.array([100.0]), np.array([0.004]), [None], at_start=0.0)
    assert got == pytest.approx([0, 0, 0.002, 0.004, 0.004])


def test_grid_places_use_race_time_and_skip_pit_lane_starters():
    from replay.progress import Fit

    def car(s, off=0.0):
        t = np.arange(-5, 1, 0.25)
        return [None, None, Fit(t + 9000, np.full(len(t), s / 5000), np.full(len(t), off), np.zeros(len(t))), t, None, []]

    names = "ABCDEFGHIJ"
    work = {c: car(-10 - 8 * k) for k, c in enumerate(names)}
    work["E"] = car(-10 - 8 * 4 + 10)  # fix is 10 m too far forward
    work["J"] = car(-10 - 8 * 9 + 20, off=14.0)  # beside the track
    got = C.grid_places(work, {c: k + 1 for k, c in enumerate(names)}, 5000.0)
    assert got["A"] * 5000 == pytest.approx(-10) and got["E"] * 5000 == pytest.approx(-42) and got["J"] * 5000 == pytest.approx(-62)


def test_check_wants_grid_order_but_leaves_out_the_pit_lane():
    cl = [v for k in range(1000) for v in (k * 5.0, 0.0, 0.0)]
    grid = {"AAA": 1, "BBB": 2, "CCC": 3, "PIT": 4}
    race = dict(moments=[dict(kind="start", title="Lights out")], tStart=0, positions=dict(hz=4, drivers=list(grid)), drivers=[dict(code=c, grid=g) for c, g in grid.items()],
                track=dict(lengthM=5000.0, centerline=cl))
    s = np.array([[100.0], [92.0], [84.0], [250.0]])
    y = np.array([[0], [0], [0], [150]])
    assert K.grid_order(race, s / 5000, s * 10, y) == []
    s[2] = 95
    assert len(K.grid_order(race, s / 5000, s * 10, y)) == 1


def test_grid_from_field_ignores_a_few_wheelspin_outliers_and_pit_starters():
    slots = np.array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0], float)
    s = -10 - 8 * (slots - 1)
    s[[1, 4]] += 45
    s[-1] = 900
    assert C.grid_from_field(slots, s) == pytest.approx(-10)
    assert C.grid_from_field(slots[:4], s[:4]) is None


def test_wrong_anchor_needs_opposite_errors_on_both_sides():
    lap = np.arange(1.0, 6.0)
    good = lap * 5000
    late = good.copy()
    late[2] += 400
    assert C.wrong_anchors(late, lap, 5000).tolist() == [False, False, True, False, False]
    longer = good.copy()
    longer[2:] += 400  # one long lap is real, for example a trip down an escape road
    assert not C.wrong_anchors(longer, lap, 5000).any()


def test_drs_codes():
    assert C.decode_drs(np.array([0, 1, 8, 10, 12, 14, 8, 3, 0])).tolist() == [0, 0, 1, 2, 2, 2, 1, 1, 0]


def test_lights_out_prefers_started_unless_lap_one_and_the_launch_both_disagree():
    field = np.full(20, 100.4)
    assert pick_lights_out(100.0, 100.1, field) == (100.0, "started")
    assert pick_lights_out(107.0, 100.0, field) == (100.0, "lap1")
    assert pick_lights_out(100.0, 93.0, field) == (100.0, "started")
    assert pick_lights_out(100.0, 93.0, np.array([])) == (93.0, "lap1")
    assert pick_lights_out(100.0, np.nan, field) == (100.0, "started")


def test_red_flag_is_held_until_the_restart():
    q = [dict(t0=0, t1=50, status="green"), dict(t0=50, t1=60, status="red"), dict(t0=60, t1=500, status="green")]
    got = X.hold_red(q, [300.0])
    assert [(s["status"], s["t0"], s["t1"]) for s in got] == [("green", 0, 50), ("red", 50, 300.0), ("green", 300.0, 500)]


def test_projection_stays_near_the_prediction_where_the_track_crosses_itself():
    a = np.arange(0, 2 * np.pi, 0.005)
    xy = np.c_[np.sin(a) * 500, np.sin(2 * a) * 300]  # a figure of eight, crossing at the origin
    line = closed_resample(xy)
    half = line.length / 2
    s, _ = project(line, np.array([0.0, 0.0]), np.array([0.0, 0.0]), np.array([20.0, half + 20.0]), half=100)
    assert abs(((s[0] + half) % line.length) - half) < 6
    assert s[1] == pytest.approx(half, abs=6)


def test_gap_lines_never_name_a_driver_or_the_plumbing():
    every = X.gap_lines(from_speed=True, map_season="2019", guessed=True, clock_loose=True, corners=False, tyres=False)
    some = X.gap_lines(from_speed=False, map_season=None, guessed=True, clock_loose=False, corners=True, tyres=True)
    race = dict(drivers=[dict(name="Ann Example", code="EXA")], gaps=every + some, journeys=[])
    assert len(every) == 5 and len(some) == 1
    assert K.shown_early(race) == []
    assert X.gap_lines(from_speed=False, map_season=None, guessed=False, clock_loose=False, corners=True, tyres=True) == []


@pytest.mark.parametrize("line", ["Example: no usable data.", "EXA is not shown.", "No car positions in the source."])
def test_check_catches_text_that_gives_something_away(line):
    assert K.shown_early(dict(drivers=[dict(name="Ann Example", code="EXA")], gaps=[line], journeys=[]))


def test_check_catches_a_promised_length():
    j = dict(id="x", title="The race in ten minutes", hook="")
    assert K.shown_early(dict(drivers=[], gaps=[], journeys=[j]))


def test_index_keys_hold_no_results():
    assert not K.INDEX_KEYS & K.SPOILERS


def test_valid_end_drops_the_invented_last_lap():
    g = pd.DataFrame(dict(Time=[90.0, 180.0, 330.0], LapStartTime=[0.0, 90.0, 180.0], LapTime=[90.0, 90.0, np.nan], Sector3SessionTime=[90.0, 180.0, np.nan]))
    assert C.valid_end(g).tolist() == [True, True, False]


def test_a_stalled_position_is_bridged():
    t = np.arange(0, 40, 0.25)
    res = np.full(len(t), 3.0)
    res[60:66] = [-20, -40, -60, -80, -60, -30]
    assert C.without_stalls(t, res) == pytest.approx(np.full(len(t), 3.0))


def test_correction_is_rate_limited_and_zero_at_the_line():
    c = np.r_[np.zeros(100), np.full(100, 40.0)]  # a 40 m jump
    got = C.limit_correction(c, np.full(200, 8.0), 0.25, np.array([20.0, 180.0]))
    assert np.abs(np.diff(got)).max() <= 2.0 + 1e-9
    assert got[[20, 180]] == pytest.approx([0, 0])
    assert got[140] == pytest.approx(40.0)
    assert got[99] + got[100] == pytest.approx(40.0)  # shared before and after the jump


def test_correction_keeps_the_grid_exactly():
    c = np.r_[np.zeros(100), np.full(100, 60.0)]
    got = C.limit_correction(c, np.full(200, 8.0), 0.25, np.array([]), hold=98)
    assert got[98] == pytest.approx(0) and np.abs(np.diff(got)).max() <= 2.0 + 1e-9


def test_shared_clock_fault_is_told_from_one_bad_car():
    from replay.progress import Fit

    t = np.arange(0.0, 400.0, 1.0)
    a = Anchors(np.array([1.0, 2.0, 3.0]), np.array([100.0, 200.0, 300.0]))
    late = np.where(t < 150, -0.05, 0.0)
    car = lambda r: [None, a, Fit(t, t, t * 0, r), t, None, []]  # noqa: E731
    assert C.shared_faults({k: car(late) for k in range(12)}, 5000.0) == [1]
    assert C.shared_faults({k: car(late if k == 0 else late * 0) for k in range(12)}, 5000.0) == []


def test_a_lap_cut_late_does_not_fold_the_line():
    from replay.track import without_overlap

    a = np.arange(0, 2 * np.pi + 0.03, 0.01)
    p = np.c_[np.cos(a) * 500, np.sin(a) * 500, a * 0]
    q = without_overlap(p)
    assert len(p) - 5 <= len(q) < len(p) and q[-1, 1] < 0


def test_a_stamp_one_lap_late_is_repaired_from_progress():
    from types import SimpleNamespace as N

    rows = [("A", 1, 0.0, 100.0, 100.0, 2), ("A", 2, 100.0, 300.0, 200.0, 2), ("A", 3, 300.0, 300.0, 1.0, 1), ("B", 1, 0.0, 90.0, 90.0, 1), ("B", 2, 90.0, 210.0, 120.0, 1)]
    r = N(laps=pd.DataFrame(rows, columns=["Driver", "LapNumber", "t0", "t1", "LapTime", "Position"]))
    t = np.arange(0, 400, 0.25)
    f = N(t=t, cars={"A": N(progress=t / 100), "B": N(progress=np.interp(t, [0, 90, 210, 400], [0, 1, 2, 3.5]))})
    assert C.repair_stamps(r, f, 5000.0) == ["A lap 2"]
    q = r.laps.iloc[1]
    assert q.t1 == pytest.approx(200) and np.isnan(q.LapTime) and q.Position == 1 and r.laps.iloc[2].t0 == pytest.approx(200)


def test_small_slow_corrections_pass_unchanged():
    c = np.sin(np.arange(200) / 40) * 3
    assert C.limit_correction(c, np.full(200, 8.0), 0.25, np.array([])) == pytest.approx(c)


def test_late_stamps_move_to_the_real_crossing_and_the_order_follows():
    from types import SimpleNamespace as N

    # B leads A by 1 s on the road at 50 m/s, but B's stamps come 100 m (2 s) late
    rows = [("A", 1, 0.0, 101.0, 1), ("B", 1, 0.0, 102.0, 2), ("A", 2, 101.0, 201.0, 1), ("B", 2, 102.0, 202.0, 2)]
    r = N(laps=pd.DataFrame(rows, columns=["Driver", "LapNumber", "t0", "t1", "Position"]))
    t = np.arange(0, 250, 0.25)
    car = lambda late, steady: N(progress=(t - late) / 100, steady=steady)  # noqa: E731
    f = N(t=t, cars={"A": car(1.0, 0.0), "B": car(2.0, 100.0)})
    gap = lambda s: pd.DataFrame(dict(Abbreviation=["A", "B"], Position=[1, 2], Time=pd.to_timedelta([200, s], unit="s")))  # noqa: E731
    r.results = gap(1.0)  # the official gap is the stamped one: the positions are wrong, not the stamps
    assert C.move_late_stamps(r, f, 5000.0) == []
    r.results = gap(-1.0 + 5)  # two seconds less than stamped, plus a 5 s penalty
    assert C.move_late_stamps(r, f, 5000.0) == ["B"]
    b = r.laps[r.laps.Driver == "B"]
    assert b.t1.tolist() == pytest.approx([100.0, 200.0]) and b.t0.tolist() == pytest.approx([0.0, 100.0])
    assert b.Position.tolist() == [1, 1]


def test_a_frozen_or_spiking_feed_does_not_move_the_dot():
    from replay.progress import Fit

    class Straight:
        length = 5000.0

        def at(self, s):
            return np.c_[s, np.zeros(len(s)), np.zeros(len(s))]

        def normal_at(self, s):
            return np.c_[np.zeros(len(s)), np.ones(len(s))]

    t = np.arange(0, 40, 0.25)
    s = 20.0 * t
    x = s.copy()
    x[60:90] = x[60]  # the feed freezes, then snaps back
    x[120] += 300  # and spikes once
    fit = Fit(t, x / 5000, np.full(len(t), 15.0), np.zeros(len(t)))
    xy = C.drawn_place(Straight(), t, s, t, fit, x, np.full(len(t), 15.0), np.ones(len(t), bool), np.full(len(t), 0.25))
    assert np.hypot(*np.diff(xy, axis=0).T).max() < 12 and np.abs(xy[:, 0] - s).max() < 12
    assert xy[:, 1] == pytest.approx(15, abs=0.1)


def test_gentle_caps_the_slope_and_leaves_an_easy_curve_alone():
    s = np.arange(0, 100, 10.0)
    assert C.gentle(s, s * 1.2) == pytest.approx(s * 1.2)
    got = C.gentle(s, np.where(s < 50, 0, 80.0))
    assert np.diff(got).max() <= 17.001 and np.diff(got).min() >= 0


def test_dot_jumps_measures_movement_beyond_progress():
    U = np.array([[0.0, 0.002, 0.004]])
    X = np.array([[0, 100, 1200]])
    assert K.dot_jumps(U, X, np.zeros_like(X), 5000.0)[0] == pytest.approx([0, 100])


def test_finish_words_never_put_the_first_car_home_behind_itself():
    gap = "3.0 s behind the winner at the line."
    assert S.finish_words("Test", 2, 1, "0.0 s behind the winner at the line.", False) == ("Test is first across the line", "Classified P2.")
    assert S.finish_words("Test", 5, 4, gap, False) == ("Test finishes P4", f"{gap} Classified P5.")
    assert S.finish_words("Test", 19, 2, gap, True) == ("Test crosses the line P2", f"{gap} Disqualified after the race.")
