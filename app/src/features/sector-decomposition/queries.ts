import { registerQuery, rawQuery } from '../../data/hooks/useQuery'
import { loadManifest, getRaceFilePath } from '../../data/manifest'
import { registerParquet } from '../../data/duckdb/register'

export interface SectorRow {
  driver_id: string
  sector: number
  avg_pace_delta_s: number
  avg_skill_residual_s: number
  avg_total_explained_s: number
  avg_consistency_index: number
  lap_count: number
}

interface Params {
  season: number
  raceId: string
}

/**
 * True when the host has no such file: 404 (403 from a bucket that hides listings), or the app's HTML page served in
 * its place (Vite and SPA hosts answer 200 text/html for a missing path). False when that cannot be established.
 */
export async function isUnpublished(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' })
    if (res.status === 404 || res.status === 403) return true
    return res.ok && (res.headers.get('content-type') ?? '').includes('text/html')
  } catch {
    return false
  }
}

export const querySectorDecomposition = registerQuery<Params, SectorRow[]>(
  'sector-decomposition.race',
  async ({ season, raceId }) => {
    if (!raceId) return []
    const manifest = await loadManifest()
    const path = getRaceFilePath(manifest, 'int_sector_residual_decomposed', season, raceId)
    const tableAlias = `int_sector_decomposed_${raceId.replace('-', '_')}`
    try {
      await registerParquet(tableAlias, path)
    } catch (err) {
      // A race with no published sector file is "no data", not a failure. Anything else is still an error.
      if (await isUnpublished(path)) return []
      throw err
    }

    return rawQuery<SectorRow>(`
      SELECT
        driver_id,
        sector,
        ROUND(AVG(sector_pace_delta_s), 4)           AS avg_pace_delta_s,
        ROUND(AVG(sector_driver_skill_residual_s), 4) AS avg_skill_residual_s,
        ROUND(AVG(sector_total_explained_s), 4)       AS avg_total_explained_s,
        ROUND(AVG(sector_consistency_index), 4)       AS avg_consistency_index,
        COUNT(*)                                      AS lap_count
      FROM ${tableAlias}
      WHERE race_year = ?
        AND race_id   = ?
        AND sector_pace_delta_s IS NOT NULL
      GROUP BY driver_id, sector
      HAVING COUNT(*) >= 3
      ORDER BY sector, avg_pace_delta_s ASC
    `, [season, raceId])
  }
)
