-- Driver x race summary ("why was he slow at Monza"). Grain: (driver_id,
-- race_id). rating_s = driver_skill_loro_s (median lap-by-lap gap to teammate,
-- negative = faster). rating_s IS the teammate gap, so teammate_gap_s =
-- rating_s (CO-01/T3: it used to be rating_s minus the teammate's rating_s,
-- i.e. twice the gap). No within-race rank or percentile (CO-01/T4): ordering
-- every driver's gap to his own teammate across the field read as a speed
-- ranking ("22nd of 22") and is not one, so the owner dropped it (2026-10-15).
-- The season mart keeps its teammate_gap_rank. positions_gained is NULL for a
-- pit-lane start (grid_position = 0), which is not a grid slot (CO-01/T5).
-- ci_low/high (TX-01): a distribution-free 95% CI for the median that
-- rating_s is, built from the same paired lap gaps, all pairs, tyre-adjusted
-- (int_driver_race_paired_laps.adjusted_paired_delta_s): the order statistics [x_j, x_{n-j+1}] of the
-- n = paired_lap_count sorted gaps, j from macro median_ci_order_rank
-- (coverage >= 95%). NULL when n < 6 (no such interval exists). Not centred
-- on rating_s; for a two-driver car the teammate's CI is the exact mirror.
-- It used to be rating_s +/- 1.96 x the SE of the mean of
-- driver_skill_residual_s over ml_eligible laps, which bracketed a number it
-- was not computed from. rating_trust_label: suppressed (n < 6, no CI),
-- thin (6 <= n < 12), ok (n >= 12).
-- n_races is 1 by construction and omitted; n_clean_laps (ml_eligible laps
-- behind the component means) is given instead.
-- TX-02 reason columns (NULL when the value is present):
--   ci_unavailable_reason  PAIRED_N_BELOW_MIN when ci_low/ci_high are NULL.
--   residual_unavailable_reason when n_clean_laps (and so every component
--     mean) is NULL: NO_TELEMETRY / TYRE_QA_QUARANTINED from
--     mart_race_coverage for the race, else NO_ML_ELIGIBLE_LAPS.
-- Components are means over ml_eligible laps. mean_constructor_component_s and
-- constructor_rank use MEASURED car-term laps only (constructor_pace_is_filled
-- = FALSE; the filled laps carry a 0.0 that is not a measurement). The mean is
-- NULL, the rank is NULL and constructor_rank_status = NO_MEASURED_LAPS when
-- the constructor has none; constructor_measured_laps_n and
-- constructor_filled_share (constructor x race, over ml_eligible laps)
-- describe the basis. mean_dirty_air_tax_s (TX-03)
-- is over ml_eligible laps with a MEASURED dirty-air tax only (a row in
-- int_dirty_air_tax_component with a non-NULL tax; n_dirty_air_measured_laps
-- counts them). fct_lap_residuals writes 0.0 on laps with no such row, and a
-- 0.0 there is not clean air, so those laps are left out; the mean is NULL
-- with dirty_air_unavailable_reason = NO_MEASURED_LAPS when none is measured.
-- CI assumption (2026-11-28 calibration): the order-statistic CI treats the
-- paired laps as independent draws. They are not (lag-1 autocorrelation of
-- the gaps within a stint ~0.24). On a split-race check (alternate 10-lap
-- blocks, so both halves span the same race phases) the CI covered ~91% for a
-- nominal 95% (91.7% on 2018-2022, 90.7% on held-out 2023+). Stint-block and
-- moving-block bootstraps and effective-n corrections were not better
-- calibrated (they over-covered at ~+30-50% width), so this CI is kept and
-- disclosed as nominal 95%, ~91% tested. It misses phase-to-phase change in a
-- race: a first-half gap matched the second half within its stated
-- uncertainty only ~65% of the time.
-- Traffic sensitivity (2026-11-28; int_driver_race_paired_lap_traffic, X/Y
-- measurement, no dirty-air price). Traffic is NOT a filter: rating_s keeps
-- every clean pair. Below: sensitivity to measured proximity imbalance (an
-- association, not a cause). Class TRAFFIC (Q5); card reads caveat only:
--   n_pairs_traffic_unknown        rated pairs where either driver's traffic
--                                  state is unknown (never read as clear)
--   n_own_traffic_teammate_clear / n_own_clear_teammate_traffic
--                                  rated pairs where exactly one of the two
--                                  was < 1 s behind or beside a car, other clear
--   gap_excl_traffic_discordant_s  median of the rated pairs minus those
--                                  discordant pairs; NULL under 6 such pairs.
--                                  A sensitivity value, not a better rating.
--   traffic_sensitivity  unmeasured: more than half the pairs have unknown
--                        traffic; not_robust: fewer than 6 non-discordant
--                        pairs, or that median leaves the CI, or it flips the
--                        sign with both |values| >= 0.05 s; robust otherwise.
--                        NULL with no paired rows.
--   gap_evidence         insufficient (n < 6, no CI), thin (6 <= n < 12),
--                        gap (CI excludes 0), close (CI includes 0 and stays
--                        within var('teammate_gap_close_halfspan_s') = 0.20 s
--                        either way), uncertain (CI includes 0, wider).
-- For a two-driver car both drivers get the same traffic_sensitivity and
-- gap_evidence, mirrored counts and a negated gap_excl_traffic_discordant_s
-- (assert_mart_race_traffic_sensitivity).
{{ config(materialized='table') }}

WITH laps AS (
    SELECT * FROM {{ ref('fct_lap_residuals') }}
),

clean AS (
    SELECT
        race_id, driver_id,
        COUNT(*) AS n_clean_laps,
        AVG(lap_time_s) AS avg_lap_time_s,
        AVG(fuel_component_s) AS mean_fuel_component_s,
        AVG(compound_component_s) AS mean_compound_component_s,
        AVG(
            CASE
                WHEN NOT constructor_pace_is_filled THEN constructor_component_s
            END
        ) AS mean_constructor_component_s,
        AVG(dirty_air_tax_s) AS mean_dirty_air_tax_s
    FROM laps
    WHERE ml_eligible = TRUE
    GROUP BY race_id, driver_id
),

-- TX-03: dirty-air mean over measured laps only (see header).
dirty_air AS (
    SELECT
        l.race_id,
        l.driver_id,
        COUNT(da.dirty_air_tax_s) AS n_dirty_air_measured_laps,
        AVG(CASE WHEN da.dirty_air_tax_s IS NOT NULL THEN l.dirty_air_tax_s END)
            AS mean_dirty_air_tax_s
    FROM laps AS l
    LEFT JOIN {{ ref('int_dirty_air_tax_component') }} AS da
        ON l.lap_id = da.lap_id
    WHERE l.ml_eligible = TRUE
    GROUP BY l.race_id, l.driver_id
),

completed AS (
    SELECT race_id, driver_id, COUNT(*) AS laps_completed
    FROM laps
    GROUP BY race_id, driver_id
),

results AS (
    SELECT
        race_id, driver_id,
        CASE
            WHEN grid_position >= 1 THEN grid_position - finish_position
        END AS positions_gained,
        -- is_retired includes late retirees with a classified position.
        -- Disqualified drivers are not flagged (is_disqualified).
        is_retired AS has_dnf
    FROM {{ ref('stg_results') }}
),

-- TX-01: the paired gaps behind rating_s, ranked, and the CI order
-- statistics.
paired AS (
    SELECT
        race_id,
        driver_id,
        adjusted_paired_delta_s AS paired_delta_s,
        COUNT(*) OVER (PARTITION BY race_id, driver_id) AS n,
        ROW_NUMBER() OVER (
            PARTITION BY race_id, driver_id ORDER BY adjusted_paired_delta_s
        ) AS delta_rank
    FROM {{ ref('int_driver_race_paired_laps') }}
    -- All pairs, tyre-adjusted (same basis as int_driver_race_skill_loro).
    WHERE adjusted_paired_delta_s IS NOT NULL
),

paired_n AS (
    SELECT DISTINCT n FROM paired
),

ci_rank AS (
    {{ median_ci_order_rank('paired_n', 'n') }}
),

paired_ci AS (
    SELECT
        p.race_id,
        p.driver_id,
        ANY_VALUE(p.n) AS paired_lap_count,
        MAX(p.paired_delta_s) FILTER (
            WHERE p.delta_rank = cr.ci_rank_j
        ) AS ci_low,
        MAX(p.paired_delta_s) FILTER (
            WHERE p.delta_rank = p.n - cr.ci_rank_j + 1
        ) AS ci_high
    FROM paired AS p
    INNER JOIN ci_rank AS cr ON p.n = cr.n
    GROUP BY p.race_id, p.driver_id
),

-- 2026-11-28: traffic exposure of the same paired rows (X/Y measurement only;
-- see int_driver_race_paired_lap_traffic). Sensitivity, never a filter on
-- rating_s or its CI.
traffic AS (
    SELECT
        race_id,
        driver_id,
        COUNT(*) FILTER (WHERE pair_traffic_unknown) AS n_pairs_traffic_unknown,
        COUNT(*) FILTER (
            WHERE own_traffic_state = 'in_traffic'
            AND teammate_traffic_state = 'clear'
        ) AS n_own_traffic_teammate_clear,
        COUNT(*) FILTER (
            WHERE own_traffic_state = 'clear'
            AND teammate_traffic_state = 'in_traffic'
        ) AS n_own_clear_teammate_traffic,
        COUNT(*) FILTER (WHERE pair_traffic_discordant IS DISTINCT FROM TRUE)
            AS n_pairs_excl_traffic_discordant,
        MEDIAN(adjusted_paired_delta_s) FILTER (
            WHERE pair_traffic_discordant IS DISTINCT FROM TRUE
        ) AS median_excl_traffic_discordant_s
    FROM {{ ref('int_driver_race_paired_lap_traffic') }}
    WHERE adjusted_paired_delta_s IS NOT NULL
    GROUP BY race_id, driver_id
),

ratings AS (
    SELECT
        driver_id, race_id, race_year, constructor_id, circuit_key,
        driver_skill_loro_s AS rating_s
    FROM {{ ref('int_driver_race_skill_loro') }}
    WHERE driver_skill_loro_s IS NOT NULL
),

counted AS (
    SELECT
        *,
        COUNT(*) OVER (PARTITION BY race_id) AS n_drivers
    FROM ratings
),

teammates AS (
    SELECT
        a.race_id,
        a.driver_id,
        b.driver_id AS teammate_id
    FROM ratings AS a
    INNER JOIN ratings AS b
        ON
            a.race_id = b.race_id
            AND a.constructor_id = b.constructor_id
            AND a.driver_id <> b.driver_id
    LEFT JOIN clean AS bc
        ON b.race_id = bc.race_id AND b.driver_id = bc.driver_id
    QUALIFY ROW_NUMBER() OVER (
        PARTITION BY a.race_id, a.driver_id
        ORDER BY bc.n_clean_laps DESC NULLS LAST, b.driver_id ASC
    ) = 1
),

constructor_agg AS (
    SELECT
        l.race_id,
        l.constructor_id,
        COUNT(*) FILTER (WHERE NOT l.constructor_pace_is_filled)
            AS constructor_measured_laps_n,
        COUNT(*) FILTER (WHERE l.constructor_pace_is_filled) * 1.0 / COUNT(*)
            AS constructor_filled_share,
        AVG(CASE WHEN NOT l.constructor_pace_is_filled
            THEN l.constructor_component_s END) AS measured_mean_s
    FROM laps AS l
    WHERE l.ml_eligible = TRUE
    GROUP BY l.race_id, l.constructor_id
),

-- Rank over constructors with measured laps only; partitioning on the
-- measured flag keeps the rest out of the ordering (their rank is NULL).
constructor_rank AS (
    SELECT
        race_id,
        constructor_id,
        constructor_measured_laps_n,
        constructor_filled_share,
        CASE WHEN constructor_measured_laps_n > 0 THEN RANK() OVER (
            PARTITION BY race_id, (constructor_measured_laps_n > 0)
            ORDER BY measured_mean_s
        ) END AS constructor_rank
    FROM constructor_agg
)

SELECT
    k.driver_id,
    k.race_id,
    k.race_year,
    dc.circuit_id,
    k.rating_s,
    k.n_drivers,
    pc.ci_low,
    pc.ci_high,
    c.n_clean_laps,
    t.teammate_id,
    CASE WHEN t.teammate_id IS NOT NULL THEN k.rating_s END AS teammate_gap_s,
    k.constructor_id,
    cr.constructor_rank,
    COALESCE(cr.constructor_measured_laps_n, 0) AS constructor_measured_laps_n,
    cr.constructor_filled_share,
    CASE
        WHEN COALESCE(cr.constructor_measured_laps_n, 0) = 0
            THEN 'NO_MEASURED_LAPS'
        ELSE 'OK'
    END AS constructor_rank_status,
    c.mean_fuel_component_s,
    c.mean_compound_component_s,
    c.mean_constructor_component_s,
    dair.mean_dirty_air_tax_s,
    c.avg_lap_time_s,
    cp.laps_completed,
    r.positions_gained,
    COALESCE(r.has_dnf, FALSE) AS has_dnf,
    pc.paired_lap_count,
    CASE
        WHEN pc.paired_lap_count >= 12 THEN 'ok'
        WHEN pc.paired_lap_count >= 6 THEN 'thin'
        ELSE 'suppressed'
    END AS rating_trust_label,
    CASE
        WHEN pc.ci_low IS NULL THEN 'PAIRED_N_BELOW_MIN'
    END AS ci_unavailable_reason,
    CASE
        WHEN c.n_clean_laps IS NOT NULL THEN NULL
        WHEN NOT rc.has_telemetry THEN 'NO_TELEMETRY'
        WHEN rc.tyre_qa_status = 'quarantined_race' THEN 'TYRE_QA_QUARANTINED'
        ELSE 'NO_ML_ELIGIBLE_LAPS'
    END AS residual_unavailable_reason,
    COALESCE(dair.n_dirty_air_measured_laps, 0) AS n_dirty_air_measured_laps,
    CASE
        WHEN dair.mean_dirty_air_tax_s IS NULL THEN 'NO_MEASURED_LAPS'
    END AS dirty_air_unavailable_reason,
    -- 2026-11-28 (see header): traffic sensitivity and evidence class.
    COALESCE(tr.n_pairs_traffic_unknown, 0) AS n_pairs_traffic_unknown,
    COALESCE(tr.n_own_traffic_teammate_clear, 0)
        AS n_own_traffic_teammate_clear,
    COALESCE(tr.n_own_clear_teammate_traffic, 0)
        AS n_own_clear_teammate_traffic,
    CASE
        WHEN tr.n_pairs_excl_traffic_discordant >= 6
            THEN tr.median_excl_traffic_discordant_s
    END AS gap_excl_traffic_discordant_s,
    CASE
        WHEN pc.paired_lap_count IS NULL THEN NULL
        WHEN
            COALESCE(tr.n_pairs_traffic_unknown, pc.paired_lap_count)
            > 0.5 * pc.paired_lap_count
            THEN 'unmeasured'
        WHEN COALESCE(tr.n_pairs_excl_traffic_discordant, 0) < 6
            THEN 'not_robust'
        WHEN
            pc.ci_low IS NOT NULL
            AND (
                tr.median_excl_traffic_discordant_s < pc.ci_low
                OR tr.median_excl_traffic_discordant_s > pc.ci_high
            )
            THEN 'not_robust'
        WHEN
            SIGN(tr.median_excl_traffic_discordant_s) <> SIGN(k.rating_s)
            AND ABS(k.rating_s) >= 0.05
            AND ABS(tr.median_excl_traffic_discordant_s) >= 0.05
            THEN 'not_robust'
        ELSE 'robust'
    END AS traffic_sensitivity,
    CASE
        WHEN
            pc.paired_lap_count IS NULL OR pc.paired_lap_count < 6
            OR pc.ci_low IS NULL
            THEN 'insufficient'
        WHEN pc.paired_lap_count < 12 THEN 'thin'
        WHEN pc.ci_low > 0 OR pc.ci_high < 0 THEN 'gap'
        WHEN
            GREATEST(ABS(pc.ci_low), ABS(pc.ci_high))
            <= {{ var('teammate_gap_close_halfspan_s') }}
            THEN 'close'
        ELSE 'uncertain'
    END AS gap_evidence
FROM counted AS k
LEFT JOIN traffic AS tr
    ON k.race_id = tr.race_id AND k.driver_id = tr.driver_id
LEFT JOIN clean AS c ON k.race_id = c.race_id AND k.driver_id = c.driver_id
LEFT JOIN dirty_air AS dair
    ON k.race_id = dair.race_id AND k.driver_id = dair.driver_id
LEFT JOIN paired_ci AS pc
    ON k.race_id = pc.race_id AND k.driver_id = pc.driver_id
LEFT JOIN completed AS cp
    ON k.race_id = cp.race_id AND k.driver_id = cp.driver_id
LEFT JOIN results AS r ON k.race_id = r.race_id AND k.driver_id = r.driver_id
LEFT JOIN teammates AS t ON k.race_id = t.race_id AND k.driver_id = t.driver_id
LEFT JOIN constructor_rank AS cr
    ON k.race_id = cr.race_id AND k.constructor_id = cr.constructor_id
LEFT JOIN {{ ref('dim_circuits') }} AS dc ON k.circuit_key = dc.circuit_key
LEFT JOIN {{ ref('mart_race_coverage') }} AS rc ON k.race_id = rc.race_id
ORDER BY k.race_year, k.race_id, k.rating_s, k.driver_id
