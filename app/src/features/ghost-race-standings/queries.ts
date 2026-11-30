import { registerQuery, rawQuery } from '../../data/hooks/useQuery'
import { loadManifest, getTablePath } from '../../data/manifest'
import { registerParquet } from '../../data/duckdb/register'

// Equal-car track record: one row per (driver, circuit, era) from
// int_driver_circuit_era_affinity. shrunk_affinity_s is the car-removed pace at this
// circuit (negative = faster than field), shrunk toward the driver's within-era mean.
export interface EraAffinityRow {
  driver_id: string
  circuit_id: string
  circuit_name: string
  era_key: string
  era_label: string
  n_obs: number
  seasons_observed_n: number
  raw_affinity_s: number
  /** The shrunk estimate and its range are NULL for a driver with too few races here (one race). */
  shrunk_affinity_s: number | null
  shrunk_affinity_se_s: number | null
  shrunk_affinity_ci_low_s: number | null
  shrunk_affinity_ci_high_s: number | null
  affinity_confidence: number
  constructor_id: string
}

export interface CircuitOption {
  circuit_id: string
  circuit_name: string
}

export interface EraOption {
  era_key: string
  era_label: string
}

async function registerTables(manifest: Awaited<ReturnType<typeof loadManifest>>) {
  const affinityPath = getTablePath(manifest, 'int_driver_circuit_era_affinity')
  await registerParquet('int_driver_circuit_era_affinity', affinityPath)

  const loroPath = getTablePath(manifest, 'int_driver_race_skill_loro')
  await registerParquet('int_driver_race_skill_loro', loroPath)
}

// Options query: every circuit that has affinity data (with display name) + the eras.
// Cross-season by design, so it ignores the global season filter.
export const queryGhostOptions = registerQuery<
  Record<string, never>,
  { circuits: CircuitOption[]; eras: EraOption[] }
>(
  'ghost-race-standings.options',
  async () => {
    const manifest = await loadManifest()
    await registerTables(manifest)

    const [circuits, eras] = await Promise.all([
      rawQuery<CircuitOption>(`
        SELECT DISTINCT circuit_id, circuit_name
        FROM int_driver_circuit_era_affinity
        ORDER BY circuit_name
      `),
      rawQuery<EraOption>(`
        SELECT DISTINCT era_key, era_label
        FROM int_driver_circuit_era_affinity
        -- ASC puts 'post2022' before 'pre2022' so the most recent era leads the dropdown
        ORDER BY era_key ASC
      `),
    ])

    return { circuits, eras }
  }
)

// Main data query: every driver's equal-car record at one (circuit, era), ranked by pace.
export const queryGhostStandings = registerQuery<
  { circuitId: string; eraKey: string },
  EraAffinityRow[]
>(
  'ghost-race-standings.data',
  async ({ circuitId, eraKey }) => {
    const manifest = await loadManifest()
    await registerTables(manifest)

    return rawQuery<EraAffinityRow>(`
      WITH driver_constructors AS (
        SELECT
          driver_id,
          constructor_id,
          COUNT(*) as n_races
        FROM int_driver_race_skill_loro
        WHERE CASE WHEN race_year < 2022 THEN 'pre2022' ELSE 'post2022' END = ?
        GROUP BY driver_id, constructor_id
      ),
      ranked_constructors AS (
        SELECT
          driver_id,
          constructor_id,
          ROW_NUMBER() OVER (PARTITION BY driver_id ORDER BY n_races DESC) as rn
        FROM driver_constructors
      )
      SELECT
        a.driver_id,
        a.circuit_id,
        a.circuit_name,
        a.era_key,
        a.era_label,
        a.n_obs,
        a.seasons_observed_n,
        a.raw_affinity_s,
        a.shrunk_affinity_s,
        a.shrunk_affinity_se_s,
        a.shrunk_affinity_ci_low_s,
        a.shrunk_affinity_ci_high_s,
        a.affinity_confidence,
        c.constructor_id
      FROM int_driver_circuit_era_affinity a
      LEFT JOIN ranked_constructors c ON a.driver_id = c.driver_id AND c.rn = 1
      WHERE a.circuit_id = ?
        AND a.era_key = ?
      ORDER BY a.shrunk_affinity_s ASC
    `, [eraKey, circuitId, eraKey])
  }
)
