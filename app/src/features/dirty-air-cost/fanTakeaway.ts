// Fan headline for the dirty air cost page: who the model charges the most time for running behind another car.
// Every charged lap costs the same fixed amount, so the margin is also given in laps. Pure; see fanTakeaway.test.ts.
import { joinNames, pickLeader, plural } from '../../ui/fan'
import type { DirtyAirResult } from './transform'

/** Totals closer than this read the same at one decimal place, so they are a tie (seconds). */
export const TIE_S = 0.05

export interface DirtyAirTakeaway {
  headline: string
  detail: string
  thin: boolean
}

/** The fixed amount one charged lap costs, read back from the data (median of total / charged laps). */
export function chargePerLap(rows: readonly DirtyAirResult[]): number | null {
  const each = rows
    .filter((r) => r.taxed_laps > 0 && Number.isFinite(r.total_dirty_air_cost_s))
    .map((r) => r.total_dirty_air_cost_s / r.taxed_laps)
    .sort((a, b) => a - b)
  return each.length ? each[Math.floor(each.length / 2)] : null
}

const secs = (s: number) => `${s.toFixed(1)}s`

const HOW = 'Each lap the model counts as following another car is charged the same amount, so more laps in traffic means a bigger total.'

export function dirtyAirTakeaway(rows: readonly DirtyAirResult[], name: (code: string) => string): DirtyAirTakeaway {
  const out = pickLeader(rows, (r) => r.total_dirty_air_cost_s, { better: 'higher', tieWithin: TIE_S })
  if (out.kind === 'empty') {
    return { headline: 'There are no dirty-air figures for this race.', detail: 'Try another race.', thin: false }
  }
  const best = out.kind === 'thin' ? out.best : out.kind === 'tie' ? out.tied[0] : out.leader
  if (best.total_dirty_air_cost_s < TIE_S) {
    return {
      headline: 'The model charges no driver any time for running behind another car in this race.',
      detail: `${plural(rows.length, 'driver')} compared.`,
      thin: rows.length < 2,
    }
  }
  switch (out.kind) {
    case 'thin':
    case 'single':
      return {
        headline: `Only ${name(best.driver_id)} has a figure here: about ${secs(best.total_dirty_air_cost_s)} lost behind other cars.`,
        detail: `With one driver there is nobody to compare against. ${HOW}`,
        thin: true,
      }
    case 'tie': {
      const each = secs(best.total_dirty_air_cost_s)
      const who = out.tied.map((r) => name(r.driver_id))
      return who.length > 3
        ? {
            headline: `${who.length} drivers are level for the most time lost behind other cars: about ${each} each.`,
            detail: `${joinNames(who)}. ${HOW}`,
            thin: false,
          }
        : { headline: `${joinNames(who)} lost the most behind other cars: about ${each} each over the race.`, detail: HOW, thin: false }
    }
    case 'clear': {
      const lapGap = out.leader.taxed_laps - out.runnerUp.taxed_laps
      const next = lapGap > 0
        ? `, ${plural(lapGap, 'lap')} more than ${name(out.runnerUp.driver_id)} (next)`
        : `. ${name(out.runnerUp.driver_id)} is next with about ${secs(out.runnerUp.total_dirty_air_cost_s)}`
      return {
        headline: `${name(out.leader.driver_id)} lost the most behind other cars: about ${secs(out.leader.total_dirty_air_cost_s)} over the race.`,
        detail: `Charged on ${out.leader.taxed_laps} of ${plural(out.leader.total_laps, 'scored lap')}${next}. ${HOW}`,
        thin: false,
      }
    }
  }
}
