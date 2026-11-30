-- int_driver_race_paired_lap_traffic (2026-11-28). Fails per offending row:
--   1. same row set as int_driver_race_paired_laps (no pair dropped or added
--      by the traffic join; grain race_id x driver_id x lap_number x teammate);
--   2. a side with no X/Y row or validity_class 'unknown' is 'unknown', never
--      'clear' (missing traffic evidence is not clear air);
--   3. pair_traffic_discordant IS NULL <=> pair_traffic_unknown;
--   4. two-driver cars: the teammate's row carries the swapped states.
WITH t AS (
    SELECT * FROM {{ ref('int_driver_race_paired_lap_traffic') }}
),

p AS (
    SELECT race_id, driver_id, lap_number, teammate_id
    FROM {{ ref('int_driver_race_paired_laps') }}
),

phys AS (
    SELECT race_id, driver_id, lap_number, validity_class
    FROM {{ ref('int_lap_physical_ahead') }}
),

row_set AS (
    SELECT
        'row_set_mismatch' AS failure,
        COALESCE(p.race_id, t.race_id) AS race_id,
        COALESCE(p.driver_id, t.driver_id) AS driver_id,
        COALESCE(p.lap_number, t.lap_number) AS lap_number
    FROM p
    FULL OUTER JOIN t
        ON
            p.race_id = t.race_id
            AND p.driver_id = t.driver_id
            AND p.lap_number = t.lap_number
            AND p.teammate_id = t.teammate_id
    WHERE p.race_id IS NULL OR t.race_id IS NULL
),

dupes AS (
    SELECT 'duplicate_key' AS failure, race_id, driver_id, lap_number
    FROM t
    GROUP BY race_id, driver_id, lap_number, teammate_id
    HAVING COUNT(*) > 1
),

unknown_as_clear AS (
    SELECT 'unknown_read_as_known' AS failure, t.race_id, t.driver_id, t.lap_number
    FROM t
    LEFT JOIN phys AS ph
        ON
            t.race_id = ph.race_id
            AND t.driver_id = ph.driver_id
            AND t.lap_number = ph.lap_number
    WHERE
        (ph.race_id IS NULL OR ph.validity_class = 'unknown')
        AND t.own_traffic_state <> 'unknown'
),

null_rule AS (
    SELECT 'discordant_null_rule' AS failure, race_id, driver_id, lap_number
    FROM t
    WHERE (pair_traffic_discordant IS NULL) <> pair_traffic_unknown
),

mirror AS (
    SELECT 'mirror_mismatch' AS failure, a.race_id, a.driver_id, a.lap_number
    FROM t AS a
    INNER JOIN t AS b
        ON
            a.race_id = b.race_id
            AND a.lap_number = b.lap_number
            AND a.driver_id = b.teammate_id
            AND a.teammate_id = b.driver_id
    WHERE
        a.own_traffic_state <> b.teammate_traffic_state
        OR a.teammate_traffic_state <> b.own_traffic_state
)

SELECT * FROM row_set
UNION ALL SELECT * FROM dupes
UNION ALL SELECT * FROM unknown_as_clear
UNION ALL SELECT * FROM null_rule
UNION ALL SELECT * FROM mirror
