# TX-33: int_track_evolution rainfall source, slope observability and base-pace coverage

**Group:** 0a bronze honesty. **Depends on:** TX-30. **Status:** MEASURED on the working tree 2026-11-22, not committed, not closed.

**This doc was written on 2026-11-29, after the work.** The board item had no doc. Everything here is copied or condensed from the TX-33 board item, history entry 2026-11-22 and decisions HD35 to HD39 in [`build-log.json`](../status/build-log.json). Nothing was re-run to write it, and it is not a reviewed spec. The race teammate-gap work that also used this id is now [TX-34](TX-34-teammate-gap-traffic-and-interval.md).

## Scope

- **Rain state.** `int_lap_rain_state` gives every lap DRY, WET or NO_WEATHER independently of the pace curve.
- **Slope observability.** Adds `rubber_slope_raw_s_per_lap`, `rubber_slope_s_per_lap` (explicit CASE, clamp unchanged), `rubber_fit_lap_count` and `rubber_status`.
- **Coverage.** `int_track_evolution` stays sparse (no generated rows, no fallbacks). The residual gains `base_pace_status` (MEASURED, THIN_CELL, NO_CELL) and `base_eligible_lap_count`.
- **ML training.** `is_training_eligible` requires `base_pace_status = 'MEASURED'`. The 39-feature contract is unchanged. The analytical `fct_lap_residuals.ml_eligible` is unchanged (HD35).

## Recorded results (2026-11-22)

- CI fixture build: PASS=1781 WARN=2 ERROR=0. Both warnings predate the change.
- 2018 to 2025 scratch build: 11,896 DRY driver-laps restored from NO_WEATHER; 1,001 WET laps stay WET. MEASURED 148,509, THIN_CELL 6,495, NO_CELL 6,402. Training-eligible laps 124,370 to 120,441; no non-measured lap is eligible.
- All 17 `fct_*` models byte-stable against the CI baseline. Three baseline hashes changed (HD39).
- Four Python ML tests failed both on this tree and on unchanged HEAD (HD36).

## Open before close

| Decision | Question |
| --- | --- |
| HD35 | Keep the analytical `ml_eligible` flag, or require a measured base |
| HD36 | Four pre-existing Python ML test failures |
| HD37 | Re-record the stale dev hash and data-profile baselines |
| HD38 | Driver-workload page and model card wording for the new training population |
| HD39 | Record the two earlier-pass baseline hashes as a labelled step |

Full downstream mart validation on real data has not been run.

## Definition of done

1. HD35 to HD39 are ruled.
2. The steps the rulings require are applied: the `ml_eligible` wording if HD35 keeps the flag, the model card and driver-workload notes (HD38), and the labelled baseline steps (HD39).
3. The full CI build passes and `snapshot_model_hashes.py --check` against the CI baseline is OK.
