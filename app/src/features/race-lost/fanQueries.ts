// Fan view only. Two reads the Engineer view does not need: the finishing order (to default to a useful driver and
// name the winner) and the model's split of the gap to the winner. The split subtracts the winner's lap terms from
// the driver's on the same lap numbers. Both laps share one field baseline, so the five identity differences add up
// exactly to the lap-time gap on those laps. Track noise belongs to the lap, not the driver, so it cancels.
import { registerQuery, rawQuery } from '../../data/hooks/useQuery'
import { loadManifest, getTablePath } from '../../data/manifest'
import { registerParquet } from '../../data/duckdb/register'

export interface FinishRow {
  driver_id: string
  finish_position: number | null
  is_classified: boolean | null
}

export interface WinnerGapRow {
  winner_id: string
  /** Lap numbers where both the driver and the winner have all five terms and a pace delta */
  n_shared: number
  /** The winner's laps with all five terms, the most that could be shared */
  winner_laps: number
  /** Driver minus winner over the shared laps, seconds; positive = the driver was slower */
  gap_s: number | null
  fuel_s: number | null
  compound_s: number | null
  constructor_s: number | null
  dirty_air_s: number | null
  skill_s: number | null
}

async function registerResults(): Promise<void> {
  const manifest = await loadManifest()
  await registerParquet('stg_results', getTablePath(manifest, 'stg_results'))
}

export const queryRaceLostFinish = registerQuery<{ season: number; raceId: string }, FinishRow[]>(
  'race-lost.fan-finish',
  async ({ season, raceId }) => {
    await registerResults()
    return rawQuery<FinishRow>(`
      SELECT driver_id, finish_position, is_classified
      FROM stg_results
      WHERE race_year = ? AND race_id = ?
      ORDER BY finish_position
    `, [season, raceId])
  }
)

export const queryRaceLostWinnerGap = registerQuery<{ season: number; raceId: string; driverId: string }, WinnerGapRow[]>(
  'race-lost.fan-winner-gap',
  async ({ season, raceId, driverId }) => {
    await registerResults()
    const manifest = await loadManifest()
    const alias = `fct_lap_residuals_${season}`
    await registerParquet(alias, getTablePath(manifest, 'fct_lap_residuals', season))

    // Same lap filter as race-lost.driver, narrowed to the closed set (all five terms present).
    return rawQuery<WinnerGapRow>(`
      WITH laps AS (
        SELECT driver_id, lap_number, pace_delta_s, fuel_component_s, compound_component_s,
               constructor_component_s, dirty_air_tax_s, driver_skill_residual_s
        FROM ${alias}
        WHERE race_year = ?
          AND race_id   = ?
          AND NOT is_major_outlier_lap
          AND fuel_component_s IS NOT NULL
          AND pace_delta_s IS NOT NULL
          AND compound_component_s IS NOT NULL
          AND constructor_component_s IS NOT NULL
          AND dirty_air_tax_s IS NOT NULL
          AND driver_skill_residual_s IS NOT NULL
      ),
      winner AS (
        SELECT driver_id FROM stg_results
        WHERE race_year = ? AND race_id = ? AND finish_position = 1
      )
      SELECT
        w.driver_id                                                AS winner_id,
        COUNT(*)                                                   AS n_shared,
        (SELECT COUNT(*) FROM laps l JOIN winner x ON l.driver_id = x.driver_id) AS winner_laps,
        SUM(a.pace_delta_s - b.pace_delta_s)                       AS gap_s,
        SUM(a.fuel_component_s - b.fuel_component_s)               AS fuel_s,
        SUM(a.compound_component_s - b.compound_component_s)       AS compound_s,
        SUM(a.constructor_component_s - b.constructor_component_s) AS constructor_s,
        SUM(a.dirty_air_tax_s - b.dirty_air_tax_s)                 AS dirty_air_s,
        SUM(a.driver_skill_residual_s - b.driver_skill_residual_s) AS skill_s
      FROM laps a
      JOIN winner w ON a.driver_id <> w.driver_id
      JOIN laps b ON b.driver_id = w.driver_id AND b.lap_number = a.lap_number
      WHERE a.driver_id = ?
      GROUP BY w.driver_id
    `, [season, raceId, season, raceId, driverId])
  }
)
