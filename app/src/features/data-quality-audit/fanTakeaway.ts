// Fan headline for "Can I trust the data?": the share of a season's laps the models can use, and the toughest race.
// A lap is usable when the pipeline's usable_for_modelling flag is true (int_lap_anomaly_flags). Pure; see
// fanTakeaway.test.ts.
import { fmtCount, joinNames, pickLeader, plural } from '../../ui/fan'
import type { QualityResult } from './transform'

/** The page's own amber line: races under this share of usable laps are flagged. */
export const LOW_USABLE_PCT = 70

export function usableShare(r: { usable_laps: number; total_laps: number }): number | null {
  return r.total_laps > 0 ? r.usable_laps / r.total_laps : null
}

/** Whole percent, never rounding a partial share to "none" or "all". */
export function pctLabel(usable: number, total: number): string {
  const p = Math.round((100 * usable) / total)
  if (p === 100 && usable < total) return 'over 99%'
  if (p === 0 && usable > 0) return 'under 1%'
  return `${p}%`
}

export function seasonTotals(rows: QualityResult[]) {
  const counted = rows.filter((r) => r.total_laps > 0)
  const sum = (key: 'total_laps' | 'usable_laps' | 'rain_laps' | 'out_in_laps') => counted.reduce((a, r) => a + Number(r[key]), 0)
  return { races: counted.length, total: sum('total_laps'), usable: sum('usable_laps'), rain: sum('rain_laps'), outIn: sum('out_in_laps') }
}

export interface QualityTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function qualityTakeaway(rows: QualityResult[], season: number, unavailable = 0): QualityTakeaway {
  const totals = seasonTotals(rows)
  const gap = unavailable > 0
    ? ` ${plural(unavailable, 'race')} ${unavailable === 1 ? 'has' : 'have'} no lap data and ${unavailable === 1 ? 'is' : 'are'} not in this figure.`
    : ''
  if (!totals.total) {
    return { headline: `There are no laps to check for ${season}.`, detail: `Try another season.${gap}`, thin: false }
  }
  const headline = `${cap(pctLabel(totals.usable, totals.total))} of laps are usable in ${season}.`
  const base = `${fmtCount(totals.usable)} of ${fmtCount(totals.total)} recorded laps can be used by the models.`
  const out = pickLeader(rows, usableShare, { better: 'lower' })
  const label = (r: QualityResult) => pctLabel(r.usable_laps, r.total_laps)

  if (totals.races === 1) {
    const only = rows.find((r) => r.total_laps > 0)!
    return { headline, detail: `${base} Only one race (${only.circuit_name}) is counted so far.${gap}`, thin: true }
  }
  // Ties are judged on the whole percent the reader sees.
  const worst = out.kind === 'clear' || out.kind === 'single' ? out.leader : out.kind === 'tie' ? out.tied[0] : null
  if (!worst) return { headline, detail: `${base}${gap}`, thin: false }
  const lowest = rows.filter((r) => r.total_laps > 0 && label(r) === label(worst))
  const toughest = lowest.length === totals.races
    ? `Every race is about the same, at ${label(worst)}.`
    : lowest.length > 3
      ? `${lowest.length} races share the lowest figure, at ${label(worst)}.`
      : lowest.length > 1
        ? `${joinNames(lowest.map((r) => r.circuit_name))} have the fewest usable laps, at ${label(worst)} each.`
        : `The toughest race is ${worst.circuit_name}, with ${label(worst)} usable.`
  return { headline, detail: `${base} ${toughest}${gap}`, thin: false }
}
