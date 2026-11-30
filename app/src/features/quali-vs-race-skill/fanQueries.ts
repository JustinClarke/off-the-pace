// Fan-only query: the same weekend figures the page averages (same filters as queries.ts), one row per driver per
// weekend, so Fan view can tell when a driver's average is decided by a single extreme weekend.
import { registerQuery, rawQuery } from '../../data/hooks/useQuery'
import { loadManifest, getTablePath } from '../../data/manifest'
import { registerParquet } from '../../data/duckdb/register'

export interface FanWeekendRow {
  driver_id: string
  delta_s: number | null
}

export const queryQualiWeekends = registerQuery<{ season: number }, FanWeekendRow[]>(
  'quali-vs-race.fan-weekends',
  async ({ season }) => {
    const manifest = await loadManifest()
    await registerParquet('int_qualifying_decomposed', await getTablePath(manifest, 'int_qualifying_decomposed'))

    return rawQuery<FanWeekendRow>(`
      SELECT driver_id, AVG(quali_vs_race_skill_delta_s) AS delta_s
      FROM int_qualifying_decomposed
      WHERE race_year = ?
        AND session_type = 'Q'
        AND dnq_flag IS NOT TRUE
        AND quali_traffic_flag IS NOT TRUE
      GROUP BY driver_id, race_id
    `, [season])
  }
)
