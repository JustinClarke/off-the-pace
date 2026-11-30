"""Load paired laps joined to traffic exposure, stint, and model tax. One row per (race, driver, lap, teammate)."""
import sys
import duckdb
import numpy as np
import pandas as pd

DB = sys.argv[1] if len(sys.argv) > 1 else None

SQL = """
WITH pl AS (SELECT * FROM int_driver_race_paired_laps),
phys AS (
  SELECT race_id, driver_id, lap_number, validity_class, time_within_1s_phys_s, time_measured_s,
         lapped_seconds_within_1s, lapped_time_measured_s, gap_ahead_phys_s, is_within_1s_of_car_ahead
  FROM int_lap_physical_ahead),
air AS (
  SELECT race_id, driver_id, lap_number, dirty_air_share_lap, time_in_dirty_air_s, min_gap_s, air_state_dominant
  FROM int_lap_air_state),
geo AS (
  SELECT g.race_id, g.driver_id, g.lap_number, g.stint_number, g.lap_in_stint, l.position
  FROM int_stint_geometry g JOIN stg_laps l ON g.lap_id = l.lap_id),
tax AS (
  SELECT d.race_id, d.driver_id, d.lap_number, t.dirty_air_tax_s
  FROM int_lap_residual_decomposed d JOIN int_dirty_air_tax_component t ON d.lap_id = t.lap_id)
SELECT pl.*,
  po.validity_class AS own_vc, po.time_within_1s_phys_s AS own_close_s, po.time_measured_s AS own_meas_s,
  po.lapped_seconds_within_1s AS own_lapped_close_s, po.lapped_time_measured_s AS own_lapped_meas_s,
  pm.validity_class AS mate_vc, pm.time_within_1s_phys_s AS mate_close_s, pm.time_measured_s AS mate_meas_s,
  pm.lapped_seconds_within_1s AS mate_lapped_close_s, pm.lapped_time_measured_s AS mate_lapped_meas_s,
  ao.dirty_air_share_lap AS own_da_share, am.dirty_air_share_lap AS mate_da_share,
  ao.min_gap_s AS own_min_gap_s, am.min_gap_s AS mate_min_gap_s,
  go.stint_number AS own_stint, gm.stint_number AS mate_stint, go.lap_in_stint AS own_lap_in_stint,
  go.position AS own_pos, gm.position AS mate_pos,
  tox.dirty_air_tax_s AS own_tax_s, tm.dirty_air_tax_s AS mate_tax_s
FROM pl
LEFT JOIN phys po ON po.race_id = pl.race_id AND po.driver_id = pl.driver_id AND po.lap_number = pl.lap_number
LEFT JOIN phys pm ON pm.race_id = pl.race_id AND pm.driver_id = pl.teammate_id AND pm.lap_number = pl.lap_number
LEFT JOIN air ao ON ao.race_id = pl.race_id AND ao.driver_id = pl.driver_id AND ao.lap_number = pl.lap_number
LEFT JOIN air am ON am.race_id = pl.race_id AND am.driver_id = pl.teammate_id AND am.lap_number = pl.lap_number
LEFT JOIN geo go ON go.race_id = pl.race_id AND go.driver_id = pl.driver_id AND go.lap_number = pl.lap_number
LEFT JOIN geo gm ON gm.race_id = pl.race_id AND gm.driver_id = pl.teammate_id AND gm.lap_number = pl.lap_number
LEFT JOIN tax tox ON tox.race_id = pl.race_id AND tox.driver_id = pl.driver_id AND tox.lap_number = pl.lap_number
LEFT JOIN tax tm ON tm.race_id = pl.race_id AND tm.driver_id = pl.teammate_id AND tm.lap_number = pl.lap_number
"""

CLEAR_MAX, FOLLOW_MIN = 0.10, 0.25


def state(vc, close, meas, lclose, lmeas, clear_max=CLEAR_MAX, follow_min=FOLLOW_MIN):
    """Per-lap exposure state from X/Y physical-ahead. UNKNOWN is never folded into CLEAR."""
    share = np.where(meas > 0, close / np.where(meas > 0, meas, 1), np.nan)
    out = np.full(len(vc), 'UNKNOWN', dtype=object)
    v = vc == 'valid_same_lap'
    out[v & (share < clear_max)] = 'CLEAR'
    out[v & (share >= clear_max) & (share < follow_min)] = 'GREY'
    out[v & (share >= follow_min)] = 'FOLLOW'
    out[np.isin(vc, ['side_by_side', 'overlapping'])] = 'BATTLE'
    out[vc == 'lapped'] = 'LAPPING'
    out[vc == 'lap1'] = 'LAP1'
    out[pd.isna(vc)] = 'NO_ROW'
    return out, share


def load(db):
    con = duckdb.connect(db, read_only=True)
    df = con.execute(SQL).df()
    for side in ('own', 'mate'):
        st, sh = state(df[f'{side}_vc'].values, df[f'{side}_close_s'].values.astype(float),
                       df[f'{side}_meas_s'].values.astype(float),
                       df[f'{side}_lapped_close_s'].values.astype(float), df[f'{side}_lapped_meas_s'].values.astype(float))
        df[f'{side}_state'] = st
        df[f'{side}_share'] = sh
    df['d_share'] = df.own_share - df.mate_share
    df['d_tax'] = df.own_tax_s - df.mate_tax_s
    df['car_race'] = df.race_id + '|' + df.constructor_id
    # canonical direction (one per car pair) for pair-level stats
    df['canon'] = df.driver_id < df.teammate_id
    # stint-pair segment: maximal run of consecutive paired laps with the same (own_stint, mate_stint)
    df = df.sort_values(['race_id', 'driver_id', 'teammate_id', 'lap_number']).reset_index(drop=True)
    g = df.groupby(['race_id', 'driver_id', 'teammate_id'], sort=False)
    brk = (df.own_stint != g.own_stint.shift()) | (df.mate_stint != g.mate_stint.shift()) | (df.lap_number != g.lap_number.shift() + 1)
    df['seg_id'] = brk.groupby([df.race_id, df.driver_id, df.teammate_id]).cumsum()
    brk2 = (df.own_stint != g.own_stint.shift()) | (df.mate_stint != g.mate_stint.shift())
    df['stintpair_id'] = brk2.groupby([df.race_id, df.driver_id, df.teammate_id]).cumsum()
    return df


if __name__ == '__main__':
    d = load(DB)
    d.to_parquet(sys.argv[2])
    print(len(d), d.canon.sum())
