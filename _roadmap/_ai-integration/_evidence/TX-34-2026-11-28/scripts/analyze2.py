"""Follow-ups: subset null, per-state traffic effect, implied traffic shift, batch-means interval."""
import sys, json
import numpy as np, pandas as pd
from scipy import stats

P, OUT = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(7)
df = pd.read_parquet(P)
c = df[df.adjusted_paired_delta_s.notna() & df.canon].copy()
c['x'] = c.adjusted_paired_delta_s
R = {}
TRAF = {'FOLLOW', 'BATTLE'}
c['own_t'] = np.where(c.own_state.isin(TRAF), 'T', np.where(c.own_state == 'CLEAR', 'C', 'U'))
c['mate_t'] = np.where(c.mate_state.isin(TRAF), 'T', np.where(c.mate_state == 'CLEAR', 'C', 'U'))

# (b) per-state effect: demeaned delta by (own,mate) state
c['x_dm'] = c.x - c.groupby('car_race').x.transform('median')
R['x_dm_by_state'] = c.groupby(['own_state', 'mate_state']).x_dm.agg(['median', 'count']).round(3).reset_index().query('count>=300').astype(str).to_dict('records')
R['x_dm_by_traffic_binary'] = c.groupby(['own_t', 'mate_t']).x_dm.agg(['median', 'count']).round(3).reset_index().astype(str).to_dict('records')

# (a) subset null: median |S_sub - S0| when keeping a random subset of the same size as the both-clear subset
rows = []
for cr, g in c.groupby('car_race'):
    n = len(g)
    bc = ((g.own_state == 'CLEAR') & (g.mate_state == 'CLEAR')).values
    k = int(bc.sum())
    if n < 6 or k < 6:
        continue
    s0 = np.median(g.x)
    s2 = np.median(g.x.values[bc])
    rnd = np.median([abs(np.median(rng.choice(g.x.values, k, replace=False)) - s0) for _ in range(50)])
    rows.append({'car_race': cr, 'n': n, 'k': k, 'abs_s2': abs(s2 - s0), 'abs_rand': rnd})
sn = pd.DataFrame(rows)
R['subset_null_both_clear'] = {'n_car_races': len(sn), 'median_abs_change_both_clear': round(sn.abs_s2.median(), 3),
                               'median_abs_change_random_same_size': round(sn.abs_rand.median(), 3),
                               'share_both_clear_change_exceeds_random': round(float((sn.abs_s2 > sn.abs_rand).mean()), 3)}

# (c) traffic exposure per car-race: binary discordance counts and implied shift
def car(g):
    tc = ((g.own_t == 'T') & (g.mate_t == 'C')).sum(); ct = ((g.own_t == 'C') & (g.mate_t == 'T')).sum()
    known = ((g.own_t != 'U') & (g.mate_t != 'U')).sum()
    return pd.Series({'n': len(g), 'n_known': known, 'own_traffic_mate_clear': tc, 'own_clear_mate_traffic': ct,
                      'S0': g.x.median()})
pc = c.groupby('car_race').apply(car, include_groups=False)
pc = pc[pc.n >= 6]
pc['known_share'] = pc.n_known / pc.n
pc['net_imb'] = (pc.own_traffic_mate_clear - pc.own_clear_mate_traffic) / pc.n
# observed per-lap traffic effect (T vs C, both directions), from (b)
eff_tc = float(c[(c.own_t == 'T') & (c.mate_t == 'C')].x_dm.median()); eff_ct = float(c[(c.own_t == 'C') & (c.mate_t == 'T')].x_dm.median())
eff = (eff_tc - eff_ct) / 2
R['observed_per_lap_traffic_effect_s'] = {'own_traffic_mate_clear': round(eff_tc, 3), 'own_clear_mate_traffic': round(eff_ct, 3), 'symmetric': round(eff, 3)}
pc['implied_shift_obs'] = pc.net_imb * eff
pc['implied_shift_x3'] = pc.net_imb * eff * 3   # stress: 3x the observed effect (~the dirty-air model's price)
R['net_imbalance'] = {'median_abs': round(float(pc.net_imb.abs().median()), 3), 'p90_abs': round(float(pc.net_imb.abs().quantile(.9)), 3),
                      'share_abs_ge_0.10': round(float((pc.net_imb.abs() >= 0.10).mean()), 3), 'share_abs_ge_0.20': round(float((pc.net_imb.abs() >= 0.20).mean()), 3),
                      'median_known_share': round(float(pc.known_share.median()), 3), 'share_known_lt_0.5': round(float((pc.known_share < 0.5).mean()), 3)}
for col in ('implied_shift_obs', 'implied_shift_x3'):
    R[col] = {'median_abs_s': round(float(pc[col].abs().median()), 4), 'p90_abs_s': round(float(pc[col].abs().quantile(.9)), 4),
              'share_could_flip_sign': round(float(((pc[col].abs() >= pc.S0.abs()) & (np.sign(pc[col]) == np.sign(pc.S0))).mean()), 3)}
pc.to_csv(OUT + '/traffic_imbalance_per_car_race.csv')

# (d) interval: batch-means effective n
def order_rank(n, a=0.025):
    if n < 6: return None
    cdf = stats.binom.cdf(np.arange(n), n, 0.5); ks = np.where(cdf <= a + 1e-12)[0]
    return int(ks.max() + 1) if len(ks) else None

def ci_q(x, neff):
    h = 1.96 * 0.5 / np.sqrt(max(neff, 1.0))
    return (np.quantile(x, max(0, .5 - h), method='inverted_cdf'), np.quantile(x, min(1, .5 + h), method='higher'))

def ci_iid(x, seg):
    x = np.sort(x); n = len(x); j = order_rank(n)
    return (x[j - 1], x[n - j]) if j else (np.nan, np.nan)

def ci_iid_q(x, seg):
    return ci_q(x, len(x))

def batch_deff(x, seg, B):
    m = np.median(x); s = np.sign(x - m)
    v = s.var()
    if v == 0: return 1.0
    bm = []
    for sid in np.unique(seg):
        z = s[seg == sid]
        for i in range(0, len(z) - B + 1, B):
            bm.append(z[i:i + B].mean())
    if len(bm) < 3: return np.nan
    return max(1.0, B * np.var(bm, ddof=1) / v)

def mk_batch(B):
    def f(x, seg):
        d = batch_deff(x, seg, B)
        if not np.isfinite(d): return (np.nan, np.nan)
        return ci_q(x, len(x) / d)
    return f

METHODS = {'iid_orderstat': ci_iid, 'iid_quantile': ci_iid_q, 'batch_B3': mk_batch(3), 'batch_B5': mk_batch(5), 'batch_B8': mk_batch(8)}

def splits(g):
    ln = g.lap_number.values
    yield 'interleaved_10lap_blocks', ((ln - 1) // 10) % 2 == 0
    yield 'interleaved_6lap_blocks', ((ln - 1) // 6) % 2 == 0
    yield 'first_second_half', ln <= np.median(ln)
    yield 'odd_even', ln % 2 == 1

rows = []
for cr, g in c.groupby('car_race'):
    g = g.sort_values('lap_number')
    if len(g) < 24: continue
    season = int(g.race_year.iloc[0])
    for sname, mA in splits(g):
        parts = {}
        for h, m in (('A', mA), ('B', ~mA)):
            gx = g[m]
            seg = np.cumsum(np.r_[True, (np.diff(gx.lap_number.values) != 1) | (np.diff(gx.own_stint.values) != 0) | (np.diff(gx.mate_stint.values) != 0)])
            parts[h] = (gx.x.values, seg)
        if min(len(parts['A'][0]), len(parts['B'][0])) < 12: continue
        mA_, mB_ = np.median(parts['A'][0]), np.median(parts['B'][0])
        for mn, f in METHODS.items():
            a = f(*parts['A']); b = f(*parts['B'])
            sa, sb = (a[1] - a[0]) / 3.92, (b[1] - b[0]) / 3.92
            z = (mA_ - mB_) / np.sqrt(sa ** 2 + sb ** 2) if np.isfinite(sa) and np.isfinite(sb) and sa + sb > 0 else np.nan
            rows.append({'split': sname, 'method': mn, 'season': season, 'z': z, 'w': a[1] - a[0]})
cal = pd.DataFrame(rows)
def summ(d):
    return d.groupby(['split', 'method']).apply(lambda g: pd.Series({'n': int(g.z.notna().sum()), 'cov': round(float((g.z.abs() < 1.96).sum() / g.z.notna().sum()), 3),
                                                                     'z_sd_rob': round(float(1.4826 * np.nanmedian(np.abs(g.z - np.nanmedian(g.z)))), 3), 'w_med': round(float(g.w.median()), 3)}), include_groups=False).reset_index().to_dict('records')
R['cal2_train_le_2022'] = summ(cal[cal.season <= 2022])
R['cal2_heldout_ge_2023'] = summ(cal[cal.season >= 2023])

# full-race: batch B5 vs iid
fw = []
for cr, g in c.groupby('car_race'):
    g = g.sort_values('lap_number'); x = g.x.values
    if len(x) < 6: continue
    seg = g.seg_id.values
    lo0, hi0 = ci_iid(x, seg); d5 = batch_deff(x, seg, 5)
    lo1, hi1 = ci_q(x, len(x) / d5) if np.isfinite(d5) else (np.nan, np.nan)
    fw.append({'car_race': cr, 'n': len(x), 'deff5': d5, 'w0': hi0 - lo0, 'w5': hi1 - lo1, 'ex0': lo0 > 0 or hi0 < 0, 'ex5': (lo1 > 0 or hi1 < 0) if np.isfinite(lo1) else np.nan})
fw = pd.DataFrame(fw)
R['full_race_batch5'] = {'n': len(fw), 'deff_unavailable': int(fw.deff5.isna().sum()), 'median_deff': round(float(fw.deff5.median()), 3), 'p90_deff': round(float(fw.deff5.quantile(.9)), 3),
                         'median_w_iid': round(float(fw.w0.median()), 3), 'median_w_b5': round(float(fw.w5.median()), 3),
                         'excl0_iid': round(float(fw.ex0.mean()), 3), 'excl0_b5': round(float(fw.ex5.dropna().mean()), 3)}
json.dump(R, open(OUT + '/diagnostics2.json', 'w'), indent=1, default=str)
for k, v in R.items():
    if isinstance(v, list):
        print(k); [print('   ', r) for r in v]
    else:
        print(k, json.dumps(v, default=str))
