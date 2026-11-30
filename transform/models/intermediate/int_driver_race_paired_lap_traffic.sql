-- Traffic exposure of each paired teammate lap (TX-34, 2026-11-28).
-- Grain: exactly the grain of int_driver_race_paired_laps, (race_id, driver_id,
-- lap_number, teammate_id), one row per paired row. Signs as there:
-- adjusted_paired_delta_s is own minus teammate, negative = faster.
--
-- MEASUREMENT ONLY, and NOT a filter. The rating (int_driver_race_skill_loro)
-- and its CI never read this model: every clean lap stays in the teammate gap
-- whatever the traffic. This model only says, per paired lap, whether each
-- driver was close behind another car, so mart_race_driver_summary can test
-- whether the gap's sign survives dropping the laps where exactly one of the
-- two was in traffic (traffic_sensitivity). Same lap number is NOT the same
-- traffic: on 52% of paired laps where both are measured the two drivers were
-- in different traffic states (2026-11-28 build).
--
-- Source: int_lap_physical_ahead (X/Y positions; decision D2: never FastF1
-- DistanceToDriverAhead, never int_lap_air_state, no dirty-air price). Per lap:
--   in_traffic  validity_class side_by_side / overlapping (wheel-to-wheel), or
--               valid_same_lap with time_within_1s_phys_s / time_measured_s
--               >= var('paired_traffic_min_share') (0.25)
--   clear       valid_same_lap with that share
--               < var('paired_traffic_clear_max_share') (0.10)
--   other       known but neither: the 0.10-0.25 band, lapped (lapping or
--               being lapped), lap 1
--   unknown     no X/Y row, validity_class 'unknown', or a valid lap with no
--               measured time. Never read as clear
--               (assert_paired_lap_traffic_grain_and_unknown).
-- pair_traffic_discordant: TRUE when one is in_traffic and the other clear;
-- FALSE when both states are known and that is not the case; NULL when either
-- is unknown (unknown is not "no difference").
{{ config(materialized='table', tags=['driver_rating']) }}

WITH paired AS (
    SELECT
        race_year,
        race_id,
        constructor_id,
        driver_id,
        teammate_id,
        lap_number,
        adjusted_paired_delta_s
    FROM {{ ref('int_driver_race_paired_laps') }}
),

phys AS (
    SELECT
        race_id,
        driver_id,
        lap_number,
        validity_class,
        CASE
            WHEN validity_class = 'valid_same_lap' AND time_measured_s > 0
                THEN time_within_1s_phys_s / time_measured_s
        END AS close_share
    FROM {{ ref('int_lap_physical_ahead') }}
),

classified AS (
    SELECT
        p.*,
        po.close_share AS own_close_share,
        pm.close_share AS teammate_close_share,
    {% for side in ['po', 'pm'] %}
        {% set col = ['own', 'teammate'][loop.index0] ~ '_traffic_state' %}
        CASE
            WHEN {{ side }}.validity_class IS NULL THEN 'unknown'
            WHEN {{ side }}.validity_class IN ('side_by_side', 'overlapping')
                THEN 'in_traffic'
            WHEN {{ side }}.validity_class = 'valid_same_lap'
                THEN CASE
                    WHEN {{ side }}.close_share IS NULL THEN 'unknown'
                    WHEN
                        {{ side }}.close_share
                        >= {{ var('paired_traffic_min_share') }}
                        THEN 'in_traffic'
                    WHEN
                        {{ side }}.close_share
                        < {{ var('paired_traffic_clear_max_share') }}
                        THEN 'clear'
                    ELSE 'other'
                    END
            WHEN {{ side }}.validity_class IN ('lapped', 'lap1') THEN 'other'
            ELSE 'unknown'
        END
            AS {{ col }}{{ ',' if not loop.last }}
    {% endfor %}
    FROM paired AS p
    LEFT JOIN phys AS po
        ON
            p.race_id = po.race_id
            AND p.driver_id = po.driver_id
            AND p.lap_number = po.lap_number
    LEFT JOIN phys AS pm
        ON
            p.race_id = pm.race_id
            AND p.teammate_id = pm.driver_id
            AND p.lap_number = pm.lap_number
)

SELECT
    *,
    CASE
        WHEN own_traffic_state = 'unknown' OR teammate_traffic_state = 'unknown'
            THEN NULL
        ELSE
            (
                own_traffic_state = 'in_traffic'
                AND teammate_traffic_state = 'clear'
            )
            OR (
                own_traffic_state = 'clear'
                AND teammate_traffic_state = 'in_traffic'
            )
    END AS pair_traffic_discordant,
    own_traffic_state = 'unknown' OR teammate_traffic_state = 'unknown'
        AS pair_traffic_unknown
FROM classified
ORDER BY race_year, race_id, driver_id, lap_number, teammate_id
