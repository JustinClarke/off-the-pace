import type { DirtyAirCostRow } from './queries'

export interface DirtyAirResult {
  rank: number
  driver_id: string
  total_dirty_air_cost_s: number
  avg_tax_s: number
  taxed_laps: number
  total_laps: number
}

/** A table row, which may be unmeasured: no total means no rank, and no measured lap means no count either. */
export interface DirtyAirRow {
  rank: number | null
  driver_id: string
  total_dirty_air_cost_s: number | null
  avg_tax_s: number | null
  taxed_laps: number | null
  total_laps: number
}

const isNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

export const isMeasured = (r: DirtyAirRow): r is DirtyAirResult =>
  r.rank !== null && isNum(r.total_dirty_air_cost_s) && isNum(r.avg_tax_s) && r.taxed_laps !== null

/** Most time lost first; drivers with no measured total come last, unranked. */
export function transform(rows: DirtyAirCostRow[]): DirtyAirRow[] {
  return rows
    .slice()
    .sort((a, b) => {
      const x = a.total_dirty_air_cost_s
      const y = b.total_dirty_air_cost_s
      if (isNum(x) && isNum(y)) return y - x
      return Number(isNum(y)) - Number(isNum(x))
    })
    .map((r, i) => ({
      // Measured rows sort first, so their index is their rank.
      rank: isNum(r.total_dirty_air_cost_s) ? i + 1 : null,
      driver_id: r.driver_id,
      total_dirty_air_cost_s: r.total_dirty_air_cost_s,
      avg_tax_s: r.avg_tax_s,
      taxed_laps: isNum(r.avg_tax_s) ? r.taxed_laps : null,
      total_laps: r.total_laps,
    }))
}

export function toCsvRows(rows: DirtyAirCostRow[]): Record<string, unknown>[] {
  return rows.map(r => ({
    driver_id: r.driver_id,
    total_dirty_air_cost_s: isNum(r.total_dirty_air_cost_s) ? r.total_dirty_air_cost_s.toFixed(3) : '',
    avg_tax_s: isNum(r.avg_tax_s) ? r.avg_tax_s.toFixed(3) : '',
    taxed_laps: isNum(r.avg_tax_s) ? r.taxed_laps : '',
    total_laps: r.total_laps,
  }))
}
