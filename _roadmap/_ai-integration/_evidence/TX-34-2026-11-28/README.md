# TX-34 evidence: race teammate gap, traffic comparability and interval calibration (2026-11-28)

Work item: [`wi/TX-34-teammate-gap-traffic-and-interval.md`](../../wi/TX-34-teammate-gap-traffic-and-interval.md).

## Build

- **Warehouse.** Scratch dbt build of the current tree, from the bronze inputs present on 2026-11-28. The build selected `+mart_race_driver_summary`, `+int_lap_air_state`, `+int_traffic_exposure_driver_race`, `+int_physical_ahead_pair_race` and `+int_driver_isolation_lap_panel`. It was not the canonical `data/dev.duckdb`, which is an unbuilt shell on this date. The archived Nov-8 build predates the tyre adjustment.
- **Rows.** 126,420 paired rows (`int_driver_race_paired_laps`) and 3,008 `mart_race_driver_summary` rows. That is 1,504 car-races (one direction per car pair), or 1,465 with n ≥ 6.
- **Scripts** (`scripts/`):
  - `load.py` joins paired laps to X/Y exposure (`int_lap_physical_ahead`), FastF1 air state, stints and the model dirty-air tax.
  - `analyze.py` computes the main diagnostics and the interval calibration.
  - `analyze2.py` runs the random-subset null, per-state effects and batch-means intervals.
  - `analyze3.py` runs the drop-the-discordant-laps sensitivity.
  - Outputs are in `out/`.
- **How to run.** Run from `transform/` (the staging views use relative bronze paths): `python load.py <db> paired.parquet` then `python analyzeN.py paired.parquet out/`.
- **Counting.** All pair-level figures count each car once: the direction with `driver_id < teammate_id`. The other direction is the exact negative.

## 1. Lineage re-audit (code, dbt manifest)

- **Eligibility.** A pair is eligible when `lap_time_s` is present, `int_event_corrections.correction_weight = 1` and `int_lap_rain_state.rainfall_flag = FALSE`.
  - The correction weight excludes: SC, VSC, red flag, pit, restart-adjacent, the soft and major outlier bands (> 120% of the race's fastest lap), local yellow, and deleted or generated laps.
  - The rain flag comes from `stg_laps` and `stg_weather` only.
- **Tyre term.** `compound_component_s` comes from `int_compound_cliff_predicted`, whose parents are `int_stint_geometry`, `race_to_track`, `dim_compounds_season` and `stg_weather`. Every join that could drop a row is a LEFT join.
- **Air state.** `int_lap_air_state` reaches `int_driver_race_paired_laps` only through sibling columns of `int_lap_residual_decomposed` that it does not read.
- **Conclusion.** The race gap is class T. The old T-F row cited a rain filter through `int_track_evolution` that no longer exists. Traffic is not an eligibility filter, so the old wording "traffic laps left out" was false.

## 2. Traffic exposure on paired laps

Exposure per lap comes from X/Y positions (`int_lap_physical_ahead`, decision D2). Clear means less than 10% of the measured lap within 1 s of the car ahead. In traffic means 25% or more, or a side-by-side or overlapping lap. Unknown is never read as clear.

| Figure | Value |
|---|---|
| Pairs with both laps valid_same_lap (fine-grained shares) | 32.9% |
| Pairs with either side unknown or without an X/Y row | 10.2% (genuinely unknown in the dbt model: 6.4%) |
| Among pairs where both states are known, states differ | **52.5%** |
| Both clear | 23.8% of all pairs |
| One in traffic, other clear (discordant), per car-race | median 22.7% of laps, p90 45.7% |

**Observed lap-time association.** Within each car-race, gaps are demeaned by the race median.

| Pair state (own / teammate) | Median gap shift |
|---|---|
| Own in traffic, teammate clear | +0.261 s (n = 7,669) |
| Own clear, teammate in traffic | −0.224 s (n = 6,706) |
| Both clear | −0.005 s |
| Both in traffic | 0.000 s |

- **Slopes.** The pooled least-absolute-deviation (LAD) slope on the close-share difference is 0.127 s per unit share. The model dirty-air tax prices the same difference at 0.333 s per unit share, 2.6 times the observed association. The model price is therefore not used.
- **Reading.** These are associations, not effects. A slower driver also tends to catch or be caught by cars.
- **Phase.** Discordance is highest early in the race (23.9%, against 15.6% mid-race and 17.2% late).
- **Clustering.** Traffic episodes are short: the median run is 1 lap and the p90 is 3 laps. 21% of following laps sit in runs of 5 laps or more.

## 3. Alternative comparisons (per car-race, n ≥ 6, 1,465 car-races)

| Estimand | Available | Laps kept (median) | Median abs change against current | Material sign changes |
|---|---|---|---|---|
| S0 current: all clean pairs, tyre-adjusted median | 100% | 100% | – | – |
| Measured pairs only (control for subsetting) | 96.2% | – | 0.126 s | 149 |
| S1 traffic-concordant pairs only | 71.3% | 22.6% | 0.131 s | 109 |
| S2 both-clear only | 68.3% | 21.1% | 0.132 s | 108 |
| S3 within-race LAD intercept at equal exposure | 54.6% | – | 0.117 s | 72 |
| S3b pooled observed slope removed | 82.7% | – | 0.114 s | 104 |
| S4 model dirty-air tax removed (model-dependent) | 98.0% | – | 0.068 s | 38 |
| **S5 drop only the traffic-discordant pairs** | **98.0%** | ~77% | **0.050 s** | see below |

How to read the table:

- **Random-subset null.** Keeping a random subset the same size as the both-clear subset moves the gap by 0.118 s (median). Both-clear moves it by 0.132 s, and exceeds the random change in only 57.6% of car-races. Clean-air-only is mostly subsetting noise, and it drops about 32% of car-races.
- **S5.** Dropping the discordant pairs moves the gap by 0.050 s against 0.036 s for random removal of the same size. That is a small systematic traffic signal.
  - Of the 713 car-races whose current CI excludes 0, 4 flip sign under S5, and 96.9% keep S5 inside the CI.
  - The 54 material flips (both values at least 0.05 s) sit almost entirely in car-races whose CI already includes 0 (3 exceptions). The largest example is 2022_7 McLaren: NOR −1.505 s, CI [−2.425, 0.137]; RIC was in traffic with NOR clear on 19 of 27 pairs, and S5 is +0.233.
- **Implied traffic shift.** Net imbalance times the observed 0.243 s effect gives a median of 0.026 s and a p90 of 0.082 s. That could flip the sign in 3% of car-races, or 10% at three times the effect.

**Decision.** Keep S0 as the answer. Expose S5 as a robustness flag (`traffic_sensitivity`), not as a replacement value. It means the comparison is sensitive to measured proximity imbalance (following within 1 s, or side by side). It does not show that traffic caused the gap. Lineage class TRAFFIC; the card uses it only as a qualitative caveat (owner ruling 2026-11-28).

## 4. Interval calibration

**Design.** Split each car-race's paired laps (n ≥ 24, both halves n ≥ 12) into halves A and B. For a calibrated method, z = (m_A − m_B) / √(se_A² + se_B²), with se = width / 3.92, should have |z| < 1.96 in 95% of car-races. Three splits:

- **Alternate 10-lap blocks (primary).** Both halves cover the same race phases, so they estimate the same full-race quantity and share little serial correlation.
- **First half against second half (stress test).** Adds phase-to-phase change.
- **Odd against even laps.** Shares serial correlation, so it is too lenient.

**Held-out test.** Nothing was tuned on 2023 or later. 2018–2022 is "train" and 2023+ is held out.

| Method | Primary split, train | Primary split, held-out 2023+ | First/second half, held-out | Odd/even | Median width (primary, held-out) |
|---|---|---|---|---|---|
| **i.i.d. order statistic (current)** | **91.7%** (z-SD 1.10) | **90.7%** | 65.3% | 99.8% | 0.727 s |
| Effective n from sign-process autocorrelation (lag-1) | 97.8% | 96.7% | 84.3% | 99.3% | 1.073 s |
| Stint-segment cluster bootstrap | 92.7% | 93.1% | 57.5% | 98.9% | 1.017 s |
| Moving-block bootstrap, L = 5 | 88.1% | 89.1% | 66.2% | 99.3% | 0.765 s |
| Moving-block bootstrap, L = 10 | 76.8% | 78.7% | 54.4% | 94.6% | 0.638 s |
| Batch-means effective n, B = 3 | 97.3% | 96.7% | 80.6% | n/a | 1.015 s |

(Primary = alternate 10-lap blocks. Coverage is the share of car-races with |z| < 1.96; the target is 95%.)

- **Lag-1 autocorrelation.** The gap's lag-1 autocorrelation within contiguous same-stint segments has a median of 0.238, and 76.8% of segments are positive. The sign process has a median of 0.138. Stint-pair segment medians carry a median 28% of the race's gap variance.
- **Current interval.** Under-covers modestly, about 91% for a nominal 95%. With 6-lap alternating blocks it covers 97%, so the truth sits roughly between 91% and 97%.
- **Alternatives.** None is better calibrated. The effective-n and batch-means variants over-cover at about 1.45 times the width. The stint-segment bootstrap reaches 93% only by being about 1.4 times wider, needs at least 2 segments, and is random.
- **Decision.** Keep the interval and disclose both numbers: it is a nominal 95% range that treats laps as independent, and it covered about 91% in held-out testing. An answer must not call it a plain 95% interval.
- **Phase change.** No method covers first-half against second-half change, so a partial-race gap does not speak for the whole race.
- Not reported: the `full_race_batch5` exclusion share in `out/diagnostics2.json` (0.001) is a known-bad figure from a dtype issue in that block.

## 5. Production columns, checked against this build

These are the `mart_race_driver_summary` columns, 3,008 driver-race rows:

| `gap_evidence` | robust | not_robust | unmeasured |
|---|---|---|---|
| gap | 1,368 | 44 | 14 |
| close | 156 | 0 | 0 |
| uncertain | 1,114 | 110 | 20 |
| thin | 42 | 58 | 4 |
| insufficient | 0 | 72 | 6 |

- **Match to Python.** The dbt columns reproduce `analyze3.py` (2022_7 McLaren: −1.505, +0.233, `not_robust`, `uncertain`).
- **Tests that passed** on this build:
  - `assert_paired_lap_traffic_grain_and_unknown`: row set equal to paired laps, unknown never read as clear, mirror states.
  - `assert_mart_race_traffic_sensitivity`: counts bounded, the NULL rules, class rules, two-driver mirror symmetry.
  - `assert_mart_race_ci_brackets_rating`, unchanged.
