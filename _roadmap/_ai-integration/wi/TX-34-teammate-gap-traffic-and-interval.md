# TX-34: race teammate gap, accurate lineage, traffic sensitivity and interval disclosure

**Group:** 1 transform + assistant. **Depends on:** TX-01 (paired CI), AX-07 (card), owner option 2 (tyre adjustment). **Status:** implemented on the working tree 2026-11-28, not committed. **Evidence:** [`_evidence/TX-34-2026-11-28/`](../_evidence/TX-34-2026-11-28/README.md).

## Question answered

"Was this driver faster than their teammate in this race?"

## Problems found (verified from code, 2026-11-28)

1. **Stale lineage class.** `race.teammate_gap` was class T-F with caveat `AIR_STATE_FILTER`. The rain filter it cited (through `int_track_evolution`) was replaced by `int_lap_rain_state`, which reads `stg_weather` only. No air-state or traffic field chooses the paired laps, so the class is T.
2. **False assistant wording.** `system.md`, the policy's accepted wording and the stub model told users "traffic laps left out". Every clean lap is kept, traffic or not, so time lost in traffic is inside the gap. The card's note "no telemetry: rain filter did not run" was also false.
3. **Same lap is not same traffic.** On 52.5% of measured paired laps the two drivers were in different traffic states. A one-sided traffic lap shifts the paired gap by about 0.24 s (observed association, not an effect).
4. **Interval assumption.** The order-statistic CI assumes independent laps. Lag-1 autocorrelation is about 0.24. Validated coverage is about 91% for a nominal 95%.

## Decisions

- **Estimand (unchanged).** Median over laps both teammates ran clean (no SC/VSC/red flag, pit, restart-adjacent, outlier, local-yellow or rain lap) of own lap time minus the teammate's on the same lap number, net of the modelled tyre-state difference. Negative = faster.
  - It is an observed comparison: it includes time either driver lost in traffic, and the tyre term is model-dependent.
  - It is not "pure driver skill" and not traffic-corrected.
- **Clean-air-only rejected as the primary answer.** It keeps a median 21% of laps, is unavailable for about 32% of car-races, and moves the gap little more than dropping a random subset of the same size (0.132 s against 0.118 s).
- **Model dirty-air price rejected.** It prices exposure at 2.6 times the observed association.
- **Traffic as a sensitivity caveat, not a filter (owner ruling 2026-11-28).**
  - The mart computes `traffic_sensitivity`. `not_robust` means that dropping the pairs where exactly one driver was close behind a car (within 1 s, or side by side) moves the median outside its nominal 95% CI, flips its sign (both |values| ≥ 0.05 s), or leaves fewer than 6 pairs. `unmeasured` means more than half the pairs lack X/Y evidence. Among car-races whose CI excludes 0, only 4 of 713 flip sign.
  - Lineage class **TRAFFIC** (Q5). The card reads it only to emit the qualitative caveats `TRAFFIC_IMBALANCE_SENSITIVE` / `TRAFFIC_UNMEASURED`. The exact counts and the sensitivity median are held and never on a card.
  - Wording: "the comparison is sensitive to measured traffic imbalance". The policy forbids "traffic explains / caused" and "because of traffic": the 0.24 s shift is an association, and "in traffic" includes wheel-to-wheel laps.
- **Evidence class** (`gap_evidence`): `insufficient` (< 6 laps), `thin` (6–11), `gap` (CI excludes 0), `close` (CI includes 0 within ±0.20 s), `uncertain` (CI includes 0, wider). The card and policy require matching wording.
- **Interval kept, disclosed precisely.** No block-aware method was better calibrated on held-out races: they over-cover at about +40–50% width, or reach 93% only by widening. Held-out 2023+ coverage 90.7% (2018–22: 91.7%). For the fan-facing demo (2026-11-28 wrap-up) the card and answers call it an "approximate range" and give no level; the coverage figure lives in the evidence and the policy. The policy still forbids an unqualified "95% CI/range", and "nominal 95%" with no coverage figure after it.

## Changes

- **dbt.**
  - New model `int_driver_race_paired_lap_traffic` at pair grain; the rating chain does not read it.
  - New columns on `mart_race_driver_summary`: `n_pairs_traffic_unknown`, `n_own_traffic_teammate_clear`, `n_own_clear_teammate_traffic`, `gap_excl_traffic_discordant_s`, `traffic_sensitivity`, `gap_evidence`.
  - Vars `paired_traffic_clear_max_share`, `paired_traffic_min_share`, `teammate_gap_close_halfspan_s`.
  - Tests `assert_paired_lap_traffic_grain_and_unknown` and `assert_mart_race_traffic_sensitivity`.
- **Assistant.**
  - `race.teammate_gap` carries `TRAFFIC_IN_GAP` (not `AIR_STATE_FILTER`), `gap_evidence` in `policy_fields`, and the caveats `TRAFFIC_IMBALANCE_SENSITIVE` / `TRAFFIC_UNMEASURED` decided from `traffic_sensitivity` (read only for that; declared as a caveat column).
  - New policy rules `TRAFFIC_IN_GAP`, `GAP_EVIDENCE_CLOSE`, `GAP_EVIDENCE_UNCERTAIN`, `TRAFFIC_IMBALANCE_SENSITIVE`, `TRAFFIC_UNMEASURED`, `GAP_INTERVAL_APPROXIMATE`.
  - `system.md`, the stub model, the eval and fixtures updated; `AIR_STATE_FILTER` is now era-only.
- **Lineage.** `ax-07-lineage/lineage.json` and `lineage.md` race rows are now T, and `status/lineage.md` section G5 is added.

## Fan-facing answer (demo wrap-up, 2026-11-28)

"On N comparable clean laps, X was G seconds per lap quicker than Y [card]. Traffic can affect this comparison, so treat it as an estimate, not a pure driver-skill score." "After the tyre adjustment" is added only when the card's `tyre_adjusted` is true; policy `GAP_NOT_TYRE_ADJUSTED` forbids the claim otherwise (the 2026-11-08 export predates the adjustment). Status doc: `status/lineage.md`, "Purpose and priorities".

## Open (owner)

1. **Q5: ruled 2026-11-28.** The traffic columns are TRAFFIC. A qualitative caveat is allowed on the live gap card; counts and the sensitivity median are held. Revisit only if Q5 is revised.
2. **"Close" threshold.** ±0.20 s per lap (156 driver-races) is kept as a documented product choice (var `teammate_gap_close_halfspan_s`).
3. **Interval.** Kept with nominal-level and observed-coverage disclosure. A validated widening factor (about 1.1) remains an option and would need re-validation on held-out races.
4. **Era and season kinds.** Their `AIR_STATE_FILTER` stays as is until its own column-level audit.
5. **Publishing.** The app reads the published parquet, so the new columns reach the card only after the next export. Until then the card says "evidence class unavailable" and emits no traffic caveat.
