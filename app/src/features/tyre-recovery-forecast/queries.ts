import { registerQuery, rawQuery } from '../../data/hooks/useQuery'
import { loadManifest, getTablePath } from '../../data/manifest'
import { registerParquet } from '../../data/duckdb/register'

export interface RecoveryRow {
  compound: string
  post_cliff_laps: number
  /** Post-cliff laps whose outcome could be observed (recovery_flag not NULL): the denominator of the rate. */
  judged_laps: number
  /** Recoveries as a share of judged_laps; NULL when no lap could be judged. */
  recovery_rate_pct: number | null
  avg_recovery_prob_pct: number
  avg_surface_bulk_ratio: number
  avg_thermal_s: number
}

/**
 * What counts as a recovery (int_tyre_surface_vs_bulk_decoupling.recovery_flag): over a post-cliff lap's next two laps
 * in the same stint, the average field-relative residual is lower (quicker) than the lap's own, by any margin; the next
 * lap alone when there is no second. The flag is NULL when that cannot be observed: this lap or the next one has no
 * residual, or there is no later lap in the stint. NULL is "unknown", so those laps are left out of the rate. Never
 * write the rate as AVG(CASE WHEN recovery_flag THEN 1 ELSE 0 END): that counts every unknown as "no recovery".
 * The other columns do not depend on an outcome and cover every post-cliff lap.
 */
export const RECOVERY_SQL = `
  SELECT
    compound,
    COUNT(*)                                                      AS post_cliff_laps,
    COUNT(recovery_flag)                                          AS judged_laps,
    ROUND(100.0 * AVG(CAST(recovery_flag AS INTEGER)), 1)         AS recovery_rate_pct,
    ROUND(AVG(recovery_probability) * 100, 1)                     AS avg_recovery_prob_pct,
    ROUND(AVG(surface_bulk_ratio), 3)                             AS avg_surface_bulk_ratio,
    ROUND(AVG(thermal_attribution_s), 3)                          AS avg_thermal_s
  FROM int_tyre_surface_vs_bulk_decoupling
  WHERE laps_past_cliff > 0
    AND compound NOT IN ('INTERMEDIATE', 'WET')
  GROUP BY compound
  ORDER BY compound
`

export const queryRecoveryForecast = registerQuery<Record<string, never>, RecoveryRow[]>(
  'tyre-recovery-forecast.all',
  async () => {
    const manifest = await loadManifest()
    const path = getTablePath(manifest, 'int_tyre_surface_vs_bulk_decoupling')
    await registerParquet('int_tyre_surface_vs_bulk_decoupling', path)

    return rawQuery<RecoveryRow>(RECOVERY_SQL, [])
  }
)
