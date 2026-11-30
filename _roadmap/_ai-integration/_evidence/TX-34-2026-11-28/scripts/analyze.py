"""Traffic-comparability diagnostics for the race teammate gap. Reads the parquet from load.py.

All pair-level statistics use the canonical direction (driver_id < teammate_id) so a two-driver car counts
once; the other direction is the exact negative.
"""
import sys
import json
import numpy as np
import pandas as pd
from scipy import stats

P = sys.argv[1]
OUT = sys.argv[2]
rng = np.random.default_rng(20261128)
df = pd.read_parquet(P)
rated = df[df.adjusted_paired_delta_s.notna()].copy()
rated['x'] = rated.adjusted_paired_delta_s
c = rated[rated.canon].copy()
R = {}

# ------------------------------------------------------------------ A. exposure coverage + discordance
R['n_paired_rows_canon'] = int(len(c))
R['n_car_races'] = int(c.car_race.nunique())
st = pd.crosstab(c.own_state, c.mate_state)
R['state_crosstab'] = st.to_dict()
known = c.own_state.isin(['CLEAR', 'GREY', 'FOLLOW']) & c.mate_state.isin(['CLEAR', 'GREY', 'FOLLOW'])
R['share_both_valid_measured'] = float(known.mean())
R['share_either_unknown_or_norow'] = float((c.own_state.isin(['UNKNOWN', 'NO_ROW']) | c.mate_state.isin(['UNKNOWN', 'NO_ROW'])).mean())
disc = (c.own_state == 'FOLLOW') & (c.mate_state == 'CLEAR') | (c.own_state == 'CLEAR') & (c.mate_state == 'FOLLOW')
R['share_discordant_follow_vs_clear_all'] = float(disc.mean())
R['share_discordant_follow_vs_clear_among_known'] = float(disc[known].mean())
R['share_both_clear_all'] = float(((c.own_state == 'CLEAR') & (c.mate_state == 'CLEAR')).mean())
# any traffic difference (incl. battle, lapping) where both sides known (not UNKNOWN/NO_ROW/LAP1)
cat_known = ~c.own_state.isin(['UNKNOWN', 'NO_ROW', 'LAP1']) & ~c.mate_state.isin(['UNKNOWN', 'NO_ROW', 'LAP1'])
R['share_state_differs_among_known'] = float((c.own_state != c.mate_state)[cat_known].mean())

# Observed lap-time association with exposure difference (within car-race, robust): median of demeaned delta by d_share bin
cv = c[known].copy()
cv['x_dm'] = cv.x - cv.groupby('car_race').x.transform('median')
cv['bin'] = pd.cut(cv.d_share, [-1.01, -0.5, -0.25, -0.1, 0.1, 0.25, 0.5, 1.01])
R['delta_by_dshare_bin'] = cv.groupby('bin', observed=True).x_dm.agg(['median', 'count']).round(3).reset_index().astype(str).to_dict('records')


# pooled observed slope: LAD of within-car-race-demeaned delta on demeaned d_share (Frisch-Waugh analogue with medians)
def lad(x, y, iters=60):
    X = np.column_stack([np.ones_like(x), x])
    b = np.linalg.lstsq(X, y, rcond=None)[0]
    for _ in range(iters):
        r = np.abs(y - X @ b)
        w = 1 / np.maximum(r, 1e-4)
        b = np.linalg.lstsq(X * w[:, None] ** 0.5, y * w ** 0.5, rcond=None)[0]
    return b


cv['ds_dm'] = cv.d_share - cv.groupby('car_race').d_share.transform('median')
beta = lad(cv.ds_dm.values, cv.x_dm.values)[1]
R['pooled_observed_slope_s_per_unit_share'] = float(beta)
# compare: pooled model tax slope (what the dirty-air model prices for the same exposure difference)
tv = cv[cv.d_tax.notna()]
R['pooled_model_tax_slope_s_per_unit_share'] = float(lad(tv.d_share.values, tv.d_tax.values)[1])

# ------------------------------------------------------------------ B. sensitivity estimands per car-race
both_clear = (c.own_state == 'CLEAR') & (c.mate_state == 'CLEAR')
concord = known & (((c.own_state == 'CLEAR') & (c.mate_state == 'CLEAR')) | ((c.own_state == 'FOLLOW') & (c.mate_state == 'FOLLOW')) | ((c.own_state == 'GREY') & (c.mate_state == 'GREY')))
c['both_clear'] = both_clear
c['concord'] = concord
c['known'] = known
c['x_beta'] = np.where(known, c.x - beta * c.d_share.fillna(0), np.nan)
c['x_tax'] = c.x - c.d_tax


def within_lad_intercept(g):
    g = g[g.known]
    if len(g) < 12 or g.d_share.abs().max() < 0.05:
        return np.nan
    return lad(g.d_share.values, g.x.values)[0]


def per_car(g):
    k = g.known
    nk = int(k.sum())
    return pd.Series({
        'race_id': g.race_id.iloc[0], 'driver_id': g.driver_id.iloc[0], 'teammate_id': g.teammate_id.iloc[0],
        'n': len(g), 'n_known': nk,
        'n_both_clear': int(g.both_clear.sum()), 'n_concord': int(g.concord.sum()),
        'n_disc': int(((g.own_state == 'FOLLOW') & (g.mate_state == 'CLEAR') | (g.own_state == 'CLEAR') & (g.mate_state == 'FOLLOW')).sum()),
        'n_own_follow_mate_clear': int(((g.own_state == 'FOLLOW') & (g.mate_state == 'CLEAR')).sum()),
        'n_mate_follow_own_clear': int(((g.own_state == 'CLEAR') & (g.mate_state == 'FOLLOW')).sum()),
        'mean_d_share': g.d_share[k].mean() if nk else np.nan,
        'S0': g.x.median(),
        'S0_known_only': g.x[k].median() if nk else np.nan,
        'S1_concord': g.x[g.concord].median() if g.concord.sum() >= 6 else np.nan,
        'S2_both_clear': g.x[g.both_clear].median() if g.both_clear.sum() >= 6 else np.nan,
        'S3_within_lad': within_lad_intercept(g),
        'S3b_pooled_beta': np.nanmedian(g.x_beta) if nk >= 6 else np.nan,
        'S4_model_tax': g.x_tax.median() if g.x_tax.notna().sum() >= 6 else np.nan,
        'n_tax': int(g.x_tax.notna().sum()),
    })


pc = c.groupby('car_race').apply(per_car, include_groups=False).reset_index()
R['n_car_races_n_ge_6'] = int((pc.n >= 6).sum())
pc6 = pc[pc.n >= 6].copy()
sens = {}
for s in ['S0_known_only', 'S1_concord', 'S2_both_clear', 'S3_within_lad', 'S3b_pooled_beta', 'S4_model_tax']:
    m = pc6[s].notna()
    d = (pc6[s] - pc6.S0)[m]
    material = m & (pc6.S0.abs() >= 0.05) & (pc6[s].abs() >= 0.05)
    sens[s] = {
        'available_car_races': int(m.sum()), 'available_share': round(float(m.mean()), 3),
        'median_abs_change_s': round(float(d.abs().median()), 3),
        'p90_abs_change_s': round(float(d.abs().quantile(0.9)), 3),
        'share_abs_change_gt_0.1s': round(float((d.abs() > 0.1).mean()), 3),
        'sign_changes_any': int((np.sign(pc6.S0[m]) != np.sign(pc6[s][m])).sum()),
        'sign_changes_material_both_ge_0.05': int((np.sign(pc6.S0[material]) != np.sign(pc6[s][material])).sum()),
        'spearman_with_S0': round(float(stats.spearmanr(pc6.S0[m], pc6[s][m]).statistic), 3),
    }
    if s in ('S1_concord', 'S2_both_clear'):
        sens[s]['median_sample_retained_share'] = round(float((pc6['n_concord' if s == 'S1_concord' else 'n_both_clear'] / pc6.n).median()), 3)
R['sensitivity_vs_S0'] = sens

# ------------------------------------------------------------------ C. clustering / dependence


def acf1(x):
    x = x - x.mean()
    d = (x ** 2).sum()
    return float((x[1:] * x[:-1]).sum() / d) if d > 0 and len(x) > 3 else np.nan


ac = []
for (cr), g in c.groupby('car_race'):
    for sid, s in g.groupby('seg_id'):
        if len(s) >= 8:
            xs = s.x.values
            ac.append({'car_race': cr, 'acf1': acf1(xs), 'acf1_sign': acf1((xs > np.median(g.x.values)).astype(float)), 'len': len(s)})
ac = pd.DataFrame(ac)
R['lag1_acf_within_contiguous_segments'] = {'median': round(float(ac.acf1.median()), 3), 'mean': round(float(ac.acf1.mean()), 3),
                                            'share_positive': round(float((ac.acf1 > 0).mean()), 3), 'n_segments': int(len(ac)),
                                            'sign_indicator_median': round(float(ac.acf1_sign.median()), 3)}
# between-stintpair variance share (ICC-style on medians): var of segment medians vs total within car-race
icc = []
for cr, g in c.groupby('car_race'):
    seg = g.groupby('stintpair_id').x
    if seg.ngroups >= 2 and len(g) >= 12:
        segmed = seg.transform('median')
        icc.append(float(np.var(segmed) / np.var(g.x)) if np.var(g.x) > 0 else np.nan)
R['stintpair_median_variance_share'] = {'median': round(float(np.nanmedian(icc)), 3), 'n_car_races': len(icc)}
# traffic episode run lengths (own FOLLOW consecutive laps)
runs = []
for (r, d), g in rated.groupby(['race_id', 'driver_id']):
    f = (g.own_state == 'FOLLOW').values
    n = 0
    for v in f:
        if v:
            n += 1
        elif n:
            runs.append(n); n = 0
    if n:
        runs.append(n)
runs = np.array(runs)
R['follow_episode_length_laps'] = {'median': float(np.median(runs)), 'p75': float(np.percentile(runs, 75)), 'p90': float(np.percentile(runs, 90)), 'share_laps_in_runs_ge_5': round(float(runs[runs >= 5].sum() / runs.sum()), 3)}
# discordance by race phase
c['phase'] = pd.cut(c.lap_number / c.groupby('race_id').lap_number.transform('max'), [0, 1 / 3, 2 / 3, 1.01], labels=['early', 'mid', 'late'])
c['stint_offset'] = c.own_stint != c.mate_stint
R['discordance_by_phase'] = c[known].groupby('phase', observed=True).apply(
    lambda g: pd.Series({'disc_share': ((g.own_state == 'FOLLOW') & (g.mate_state == 'CLEAR') | (g.own_state == 'CLEAR') & (g.mate_state == 'FOLLOW')).mean(), 'both_clear_share': g.both_clear.mean(), 'n': len(g)}), include_groups=False).round(3).to_dict('index')
R['discordance_by_stint_offset'] = c[known].groupby('stint_offset').apply(
    lambda g: pd.Series({'disc_share': ((g.own_state == 'FOLLOW') & (g.mate_state == 'CLEAR') | (g.own_state == 'CLEAR') & (g.mate_state == 'FOLLOW')).mean(), 'both_clear_share': g.both_clear.mean(), 'n': len(g)}), include_groups=False).round(3).to_dict('index')

# ------------------------------------------------------------------ E. selection: both-clear subset vs all
sel = {}
for name, m in [('all', np.ones(len(c), bool)), ('both_clear', both_clear.values), ('discordant', disc.values)]:
    s = c[m]
    sel[name] = {'n': int(len(s)), 'phase_early': round(float((s.phase == 'early').mean()), 3), 'phase_late': round(float((s.phase == 'late').mean()), 3),
                 'median_own_pos': float(s.own_pos.median()), 'share_front_runner_pos_le_3': round(float((s.own_pos <= 3).mean()), 3),
                 'median_lap_in_stint': float(s.own_lap_in_stint.median())}
R['selection_profile'] = sel

# ------------------------------------------------------------------ D. interval calibration
J = {}


def order_rank(n, a=0.025):
    if n < 6:
        return None
    cdf = stats.binom.cdf(np.arange(n), n, 0.5)
    ks = np.where(cdf <= a + 1e-12)[0]
    return int(ks.max() + 1) if len(ks) else None


def ci_orderstat(x):
    x = np.sort(x); n = len(x); j = order_rank(n)
    return (x[j - 1], x[n - j]) if j else (np.nan, np.nan)


def ci_neff(x, seg):
    """Order-stat CI at an effective n from the lag-1 autocorrelation of the sign process within contiguous segments."""
    n = len(x)
    if n < 6:
        return (np.nan, np.nan), np.nan
    m = np.median(x)
    s = (x > m).astype(float) - (x < m).astype(float)
    num = den = 0.0
    for sid in np.unique(seg):
        v = s[seg == sid]
        if len(v) >= 2:
            num += (v[1:] * v[:-1]).sum()
        den += (v ** 2).sum()
    rho = max(0.0, min(0.9, num / den)) if den > 0 else 0.0
    neff = n * (1 - rho) / (1 + rho)
    # asymptotic quantile levels for neff, applied to the n observed laps
    h = 1.96 * 0.5 / np.sqrt(max(neff, 1.0))
    lo, hi = max(0.0, 0.5 - h), min(1.0, 0.5 + h)
    return (np.quantile(x, lo, method='inverted_cdf'), np.quantile(x, hi, method='higher')), neff


def ci_block_boot(x, seg, B=400):
    """Bootstrap of the median resampling contiguous stint-pair segments (cluster bootstrap)."""
    ids = np.unique(seg)
    if len(ids) < 2:
        return (np.nan, np.nan)
    groups = [x[seg == i] for i in ids]
    meds = np.empty(B)
    for b in range(B):
        pick = rng.integers(0, len(ids), len(ids))
        meds[b] = np.median(np.concatenate([groups[i] for i in pick]))
    return tuple(np.quantile(meds, [0.025, 0.975]))


def ci_mbb(x, L=5, B=400):
    """Moving-block bootstrap of the median (blocks of L consecutive paired laps)."""
    n = len(x)
    if n < max(6, L + 1):
        return (np.nan, np.nan)
    starts = np.arange(n - L + 1)
    k = int(np.ceil(n / L))
    meds = np.empty(B)
    for b in range(B):
        s = rng.choice(starts, k)
        idx = (s[:, None] + np.arange(L)[None, :]).ravel()[:n]
        meds[b] = np.median(x[idx])
    return tuple(np.quantile(meds, [0.025, 0.975]))


METHODS = {
    'iid_orderstat': lambda x, seg: ci_orderstat(x),
    'neff_orderstat': lambda x, seg: ci_neff(x, seg)[0],
    'stintseg_boot': lambda x, seg: ci_block_boot(x, seg),
    'mbb_L5': lambda x, seg: ci_mbb(x, 5),
    'mbb_L10': lambda x, seg: ci_mbb(x, 10),
}


def splits(g):
    """Yield (name, maskA) for three split designs."""
    ln = g.lap_number.values
    yield 'odd_even', (ln % 2 == 1)
    yield 'interleaved_10lap_blocks', ((ln - 1) // 10) % 2 == 0
    yield 'first_second_half', ln <= np.median(ln)


rows = []
for cr, g in c.groupby('car_race'):
    g = g.sort_values('lap_number')
    if len(g) < 24:
        continue
    season = int(g.race_year.iloc[0])
    for sname, mA in splits(g):
        parts = {}
        for h, m in (('A', mA), ('B', ~mA)):
            gx = g[m]
            x = gx.x.values
            # recompute contiguity within the half
            seg = np.cumsum(np.r_[True, (np.diff(gx.lap_number.values) != 1) | (np.diff(gx.own_stint.values) != 0) | (np.diff(gx.mate_stint.values) != 0)])
            parts[h] = (x, seg)
        if min(len(parts['A'][0]), len(parts['B'][0])) < 12:
            continue
        mA_, mB_ = np.median(parts['A'][0]), np.median(parts['B'][0])
        for mname, f in METHODS.items():
            ciA = f(*parts['A']); ciB = f(*parts['B'])
            seA = (ciA[1] - ciA[0]) / 3.92; seB = (ciB[1] - ciB[0]) / 3.92
            z = (mA_ - mB_) / np.sqrt(seA ** 2 + seB ** 2) if np.isfinite(seA) and np.isfinite(seB) and (seA + seB) > 0 else np.nan
            rows.append({'car_race': cr, 'season': season, 'split': sname, 'method': mname, 'z': z,
                         'A_covers_mB': ciA[0] <= mB_ <= ciA[1] if np.isfinite(ciA[0]) else np.nan,
                         'widthA': ciA[1] - ciA[0], 'nA': len(parts['A'][0])})
cal = pd.DataFrame(rows)
cal.to_parquet(OUT + '/calibration_rows.parquet')
summ = cal.groupby(['split', 'method']).apply(lambda g: pd.Series({
    'n_car_races': int(g.z.notna().sum()),
    'share_abs_z_lt_1.96': round(float((g.z.abs() < 1.96).mean()), 3),
    'z_sd_robust': round(float(1.4826 * np.nanmedian(np.abs(g.z - np.nanmedian(g.z)))), 3),
    'cross_cover_A_mB': round(float(g.A_covers_mB.astype(float).mean()), 3),
    'median_widthA_s': round(float(g.widthA.median()), 3)}), include_groups=False)
R['interval_calibration_all_seasons'] = summ.reset_index().to_dict('records')
# held-out seasons: tune nothing on 2023+, report it separately (L chosen on <= 2022 below)
held = cal[cal.season >= 2023].groupby(['split', 'method']).apply(lambda g: pd.Series({
    'n_car_races': int(g.z.notna().sum()),
    'share_abs_z_lt_1.96': round(float((g.z.abs() < 1.96).mean()), 3),
    'cross_cover_A_mB': round(float(g.A_covers_mB.astype(float).mean()), 3),
    'median_widthA_s': round(float(g.widthA.median()), 3)}), include_groups=False)
train = cal[cal.season <= 2022].groupby(['split', 'method']).apply(lambda g: round(float((g.z.abs() < 1.96).mean()), 3), include_groups=False)
R['interval_calibration_train_le_2022'] = {f'{k[0]}|{k[1]}': v for k, v in train.items()}
R['interval_calibration_heldout_ge_2023'] = held.reset_index().to_dict('records')

# full-race widths per method (what a fan would see)
fw = []
for cr, g in c.groupby('car_race'):
    g = g.sort_values('lap_number')
    if len(g) < 6:
        continue
    x = g.x.values
    seg = g.seg_id.values
    lo0, hi0 = ci_orderstat(x)
    (lo1, hi1), neff = ci_neff(x, seg)
    lo2, hi2 = ci_mbb(x, 5)
    fw.append({'car_race': cr, 'n': len(x), 'neff': neff, 'S0': np.median(x), 'w_iid': hi0 - lo0, 'w_neff': hi1 - lo1, 'w_mbb5': hi2 - lo2,
               'excl0_iid': (lo0 > 0) or (hi0 < 0), 'excl0_neff': (lo1 > 0) or (hi1 < 0), 'excl0_mbb5': (lo2 > 0) or (hi2 < 0)})
fw = pd.DataFrame(fw)
fw.to_parquet(OUT + '/full_race_intervals.parquet')
R['full_race_interval_summary'] = {
    'n_car_races': int(len(fw)), 'median_n': float(fw.n.median()), 'median_neff_over_n': round(float((fw.neff / fw.n).median()), 3),
    'median_width_iid': round(float(fw.w_iid.median()), 3), 'median_width_neff': round(float(fw.w_neff.median()), 3), 'median_width_mbb5': round(float(fw.w_mbb5.median()), 3),
    'share_excludes_zero_iid': round(float(fw.excl0_iid.mean()), 3), 'share_excludes_zero_neff': round(float(fw.excl0_neff.mean()), 3), 'share_excludes_zero_mbb5': round(float(fw.excl0_mbb5.mean()), 3)}

pc.to_csv(OUT + '/per_car_race_sensitivity.csv', index=False)
json.dump(R, open(OUT + '/diagnostics.json', 'w'), indent=1, default=str)
print(json.dumps(R, indent=1, default=str))
