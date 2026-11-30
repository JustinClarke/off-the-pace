// Fan view only: who finished where (stg_results, the same rows the assistant's race result uses) and whether any set
// of tyres ended under a red flag. The Gantt data itself comes from the page's own queries.
import { registerQuery, rawQuery } from '../../data/hooks/useQuery'
import { loadManifest, getTablePath } from '../../data/manifest'
import { registerParquet } from '../../data/duckdb/register'

export interface FanFinishRow {
  driver_id: string
  finish_position: number | null
  is_classified: boolean | null
}

export interface FanRaceFacts {
  results: FanFinishRow[]
  /** True when at least one set of tyres ended while the race was red-flagged. */
  redFlag: boolean
}

export const queryFanRaceFacts = registerQuery<{ race_id: string }, FanRaceFacts>(
  'pit-strategy.fan-race-facts',
  async ({ race_id }) => {
    const manifest = await loadManifest()
    await Promise.all([
      registerParquet('stg_results', getTablePath(manifest, 'stg_results')),
      registerParquet('fct_stint_features', getTablePath(manifest, 'fct_stint_features')),
    ])
    const [results, red] = await Promise.all([
      rawQuery<FanFinishRow>(
        `SELECT driver_id, CAST(finish_position AS INTEGER) AS finish_position, is_classified
           FROM stg_results WHERE race_id = ?`,
        [race_id],
      ),
      rawQuery<{ red_stints: number }>(
        `SELECT CAST(COUNT(*) AS INTEGER) AS red_stints
           FROM fct_stint_features WHERE race_id = ? AND stint_end_cause = 'red'`,
        [race_id],
      ),
    ])
    return { results, redFlag: Number(red[0]?.red_stints ?? 0) > 0 }
  },
)
