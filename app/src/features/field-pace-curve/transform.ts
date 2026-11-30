import type { FieldPaceRow } from './queries'
import type { MaybeCIPoint } from '../../ui/charts/LineWithCIRibbon'

export interface TransformResult {
  points: MaybeCIPoint[]
  /** True if any laps had low_sample_flag */
  hasLowSample: boolean
  /** Laps whose smoothed value is missing. Drawn as gaps. */
  missingLaps: number
  /** Over the measured values only; null when nothing was measured. */
  minPace: number | null
  maxPace: number | null
}

const isNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

export function transform(rows: FieldPaceRow[]): TransformResult {
  if (!rows.length) return { points: [], hasLowSample: false, missingLaps: 0, minPace: null, maxPace: null }

  // Use the smoothed line as primary (y), raw trimmed mean as the secondary (y2)
  // lo/hi = the range between smoothed and raw, giving a "spread" ribbon
  // A missing value stays null (a gap in the line): Math.min/max would read null as 0.
  const points: MaybeCIPoint[] = rows.map(r => {
    const y = r.field_pace_smoothed_s
    const y2 = r.field_pace_trimmed_mean_s
    const both = isNum(y) && isNum(y2)
    return {
      x: r.lap_number,
      y,
      lo: both ? Math.min(y, y2) : null,
      hi: both ? Math.max(y, y2) : null,
      y2,
    }
  })

  const allPaces = rows.flatMap(r => [r.field_pace_smoothed_s, r.field_pace_trimmed_mean_s]).filter(isNum)
  return {
    points,
    hasLowSample: rows.some(r => r.low_sample_flag),
    missingLaps: rows.filter(r => !isNum(r.field_pace_smoothed_s)).length,
    minPace: allPaces.length ? Math.min(...allPaces) : null,
    maxPace: allPaces.length ? Math.max(...allPaces) : null,
  }
}

export function toCsvRows(rows: FieldPaceRow[]): Record<string, unknown>[] {
  return rows.map(r => ({
    lap_number: r.lap_number,
    field_pace_smoothed_s: isNum(r.field_pace_smoothed_s) ? r.field_pace_smoothed_s.toFixed(4) : '',
    field_pace_trimmed_mean_s: isNum(r.field_pace_trimmed_mean_s) ? r.field_pace_trimmed_mean_s.toFixed(4) : '',
    eligible_lap_count: r.eligible_lap_count,
    low_sample_flag: r.low_sample_flag,
  }))
}
