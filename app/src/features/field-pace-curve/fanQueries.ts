// Fan-view read of the field pace curve: the same rows as the page query plus which laps ran under (or just after) a
// neutralisation and whether rain was recorded, so the Fan takeaway can compare green-flag laps only.
import { registerQuery, rawQuery } from '../../data/hooks/useQuery'
import { loadManifest, getTablePath } from '../../data/manifest'
import { registerParquet } from '../../data/duckdb/register'
import type { FanPaceRow } from './fanTakeaway'

export const queryFieldPaceFan = registerQuery<{ season: number; raceId: string }, FanPaceRow[]>(
  'field-pace.fan',
  async ({ season, raceId }) => {
    const manifest = await loadManifest()
    await Promise.all([
      registerParquet('int_field_pace_curve', getTablePath(manifest, 'int_field_pace_curve')),
      registerParquet('int_track_evolution', getTablePath(manifest, 'int_track_evolution')),
    ])

    return rawQuery<FanPaceRow>(`
      SELECT
        CAST(f.lap_number AS INTEGER) AS lap_number,
        f.field_pace_smoothed_s,
        f.is_neutralised_lap,
        f.is_restart_adjacent_lap,
        t.rainfall_flag
      FROM int_field_pace_curve f
      LEFT JOIN int_track_evolution t
        ON t.race_year = f.race_year AND t.race_id = f.race_id AND t.lap_number = f.lap_number
      WHERE f.race_year = ?
        AND f.race_id = ?
      ORDER BY f.lap_number
    `, [season, raceId])
  }
)
