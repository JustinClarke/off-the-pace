# Trial rebuild, 2026-11-29

Run by a delegated agent in scratch. Condensed from its report; **not re-run**, except the prediction table versions. No repo data was written. The scratch warehouse, export and logs are temporary.

## Build on real Bronze, one thread

| Pass | What | Result | Time |
| --- | --- | --- | --- |
| 1 | full `dbt build`, as the Makefile does | PASS 621, ERROR 18, SKIP 1193 of 1832 | 11 min |
| 2a | seeds and models, tests excluded, empty fit stub | 138 OK | 39 min (about 31 in three Python physical-ahead models) |
| 2b | isotonic fit, envelope rebuild | OK | seconds |
| 2c | all tests | PASS 1668, WARN 4, ERROR 19 of 1691 | 6.5 min |

Peak memory was about 24 GB on a 24 GB machine.

## Blockers

1. `data/fits/degradation_isotonic.parquet` is missing. The fitter reads `mart_degradation_history_envelope`, which needs the file.
2. 15 tests fail on 2026 rows only (no seed rows): 8 `relationships_*_race_id` to `race_to_track`, `assert_race_to_track_covers_all_races`, `assert_fuel_load_matches_scheduled_distance`, `assert_push_residual_fuel_neutral`, `assert_stint_geometry_2018_compound_code_null`, `assert_microsector_corner_class_covers_panel`, both `*_agrees_with_blue_flags`. That a 2026 filter clears them is inferred. TX-30 step g lists filtering or seeding; HD17 sets 2026 aside.
3. `assert_isolation_nonestimable_evidence` and `assert_no_telemetry_reason_allow_list` hold on the CI fixture and fail on full data.
4. `assert_sector_aggregates_to_lap`: lap `2018_2018_4_SAI_8`, sectors sum to 109.49 s against a 111.50 s lap.
5. `assert_prior_season_labels_frozen`, 7 seasons, as expected.
6. `data/marts/` holds neither ML parquet, so an export drops `mart_degradation_predictions` and `driver_network_rating` and only prints "skipping".

## 2020 round 1

New Bronze lap rows are shifted about 347 s against every other stream from between laps 2 and 10. Stint, compound and tyre age are stamped 3 to 5 laps late, tyre QA quarantines the race, compound is NULL on all 684 laps, so there is no label. The 2026-11-14 ingest recorded it as passing. A re-fetch may fix it (not guaranteed) and needs the Bronze lock updated. Older Bronze also lacked about five laps of this race. The trial export carries the misaligned rows.

## Predictions

- Published CDN table: `v11`, predicted 2026-09-05 (re-checked on 2018 and 2024). Local export table: `v14`, predicted 2026-09-22.
- Control: a table scored from local `.bst` boosters matches local ONNX on 161,406 laps within 1 ms.
- Rebuilt table (local boosters) against the published ONNX, all laps: median p50 gap 0.94 s, cliff class differs on 36.3%.
- The rebuilt table marks 2025 `is_holdout`, but both model sets trained on 2018 to 2025.

## The app on the trial export

All 60 routes, both views: no error screens (build without Blind Test gaps, predictions generated in scratch). Against the current export: same 57 table names, `int_qualifying_decomposed.fuel_component_s` removed, 2026 rows leak into several tables and add a 2026 card file, ratings disappear for 2018_3, 2020_1, 2020_14, 2022_18, 2024_21 and 2025_6, and 132 of 173 driver-seasons change teammate-gap rank.
