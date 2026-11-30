-- mart_race_driver_summary traffic sensitivity and gap_evidence (2026-11-28).
-- Fails per offending row:
--   1. counts are within paired_lap_count (no zero-filled or invented pairs);
--   2. gap_excl_traffic_discordant_s is NULL <=> fewer than 6 pairs remain
--      after dropping the discordant ones;
--   3. 'unmeasured' <=> more than half the pairs have unknown traffic;
--   4. gap_evidence agrees with n and the CI (gap only when the CI excludes 0;
--      close only when it includes 0 within the close half-span);
--   5. two-driver cars: same traffic_sensitivity and gap_evidence for both,
--      mirrored discordant counts, negated gap_excl_traffic_discordant_s.
-- Plus a vacuity guard: fails once if no rated row has a traffic state.
WITH m AS (
    SELECT * FROM {{ ref('mart_race_driver_summary') }}
),

bad AS (
    SELECT 'count_bounds' AS failure, race_id, driver_id FROM m
    WHERE
        n_pairs_traffic_unknown + n_own_traffic_teammate_clear
        + n_own_clear_teammate_traffic > COALESCE(paired_lap_count, 0)
    UNION ALL
    SELECT 'gap_excl_null_rule', race_id, driver_id FROM m
    WHERE
        paired_lap_count IS NOT NULL
        AND (gap_excl_traffic_discordant_s IS NULL)
        <> (
            paired_lap_count - n_own_traffic_teammate_clear
            - n_own_clear_teammate_traffic < 6
        )
    UNION ALL
    SELECT 'unmeasured_rule', race_id, driver_id FROM m
    WHERE
        paired_lap_count IS NOT NULL
        AND (traffic_sensitivity = 'unmeasured')
        <> (n_pairs_traffic_unknown > 0.5 * paired_lap_count)
    UNION ALL
    SELECT 'gap_evidence_rule', race_id, driver_id FROM m
    WHERE
        (gap_evidence = 'insufficient') <> (COALESCE(paired_lap_count, 0) < 6 OR ci_low IS NULL)
        OR (gap_evidence = 'gap' AND NOT (ci_low > 0 OR ci_high < 0))
        OR (gap_evidence IN ('close', 'uncertain') AND (ci_low > 0 OR ci_high < 0))
        OR (
            gap_evidence = 'close'
            AND GREATEST(ABS(ci_low), ABS(ci_high)) > {{ var('teammate_gap_close_halfspan_s') }}
        )
        OR (gap_evidence = 'thin' AND NOT paired_lap_count BETWEEN 6 AND 11)
),

two_driver_cars AS (
    SELECT race_id, constructor_id FROM m
    GROUP BY race_id, constructor_id HAVING COUNT(*) = 2
),

mirror AS (
    SELECT 'mirror_mismatch' AS failure, a.race_id, a.driver_id
    FROM m AS a
    INNER JOIN two_driver_cars AS c
        ON a.race_id = c.race_id AND a.constructor_id = c.constructor_id
    INNER JOIN m AS b
        ON
            a.race_id = b.race_id
            AND a.constructor_id = b.constructor_id
            AND a.driver_id < b.driver_id
    WHERE
        a.traffic_sensitivity IS DISTINCT FROM b.traffic_sensitivity
        OR a.gap_evidence IS DISTINCT FROM b.gap_evidence
        OR a.n_own_traffic_teammate_clear <> b.n_own_clear_teammate_traffic
        OR a.n_pairs_traffic_unknown <> b.n_pairs_traffic_unknown
        OR ABS(
            COALESCE(a.gap_excl_traffic_discordant_s, 0)
            + COALESCE(b.gap_excl_traffic_discordant_s, 0)
        ) > 1e-9
        OR (a.gap_excl_traffic_discordant_s IS NULL)
        <> (b.gap_excl_traffic_discordant_s IS NULL)
),

vacuity AS (
    SELECT 'no_traffic_state_anywhere' AS failure, NULL AS race_id, NULL AS driver_id
    WHERE NOT EXISTS (
        SELECT 1 FROM m WHERE traffic_sensitivity IN ('robust', 'not_robust')
    )
)

SELECT * FROM bad
UNION ALL SELECT * FROM mirror
UNION ALL SELECT * FROM vacuity
