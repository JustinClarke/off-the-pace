import type { RecoveryRow } from './queries'

/**
 * "46–64%": the whole-percent range of one column across the compound rows. The page's
 * interpretation note is built from this rather than typed in, because a typed-in range
 * once disagreed with what the page's own query returned (F49, WI-15b).
 */
export function pctRange(rows: RecoveryRow[], key: 'recovery_rate_pct' | 'avg_recovery_prob_pct'): string {
  const xs = rows.map(r => r[key]).filter((x): x is number => Number.isFinite(x))
  if (xs.length === 0) return '–'
  const lo = Math.round(Math.min(...xs))
  const hi = Math.round(Math.max(...xs))
  return lo === hi ? `${lo}%` : `${lo}–${hi}%`
}

/** How many post-cliff laps could not be judged, and so are outside the recovery rate. */
export function unjudged(rows: RecoveryRow[]): { laps: number; of: number; pct: number } {
  const of = rows.reduce((n, r) => n + Number(r.post_cliff_laps), 0)
  const laps = of - rows.reduce((n, r) => n + Number(r.judged_laps), 0)
  return { laps, of, pct: of ? Math.round((1000 * laps) / of) / 10 : 0 }
}

export function toCsvRows(rows: RecoveryRow[]): Record<string, unknown>[] {
  return rows.map(r => ({
    compound: r.compound,
    post_cliff_laps: r.post_cliff_laps,
    judged_laps: r.judged_laps,
    recovery_rate_pct: r.recovery_rate_pct ?? '',
    avg_recovery_prob_pct: r.avg_recovery_prob_pct,
    avg_surface_bulk_ratio: r.avg_surface_bulk_ratio,
    avg_thermal_s: r.avg_thermal_s,
  }))
}
