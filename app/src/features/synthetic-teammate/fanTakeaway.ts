// Fan headline for the Synthetic Teammate page. avg_skill_proxy_s is positive when the driver is faster than the model
// teammate (int_synthetic_teammate: adjusted teammate lap minus the driver's lap). Pure; see fanTakeaway.test.ts.
import { fmtSeconds, joinNames, pickLeader, plural } from '../../ui/fan'
import type { SyntheticTmPoint } from './transform'

/** The query's own floor: 3 comparable races. */
export const MIN_RACES = 3
/** The page's own verdict band (transform.ts): within this of zero a driver is "even" with the model teammate. */
export const EVEN_S = 0.1
/** Gaps this close read the same at two decimals, so they are level. */
export const TIE_S = 0.005

export interface SyntheticTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const CAVEAT = "The model teammate is not a real driver: it is the real teammate's lap times, adjusted by a model to the driver's tyres."

/** "LAW, TSU" -> "Lawson and Tsunoda". */
export function teammateNames(ids: string, name: (code: string) => string): string {
  return joinNames(ids.split(',').map((s) => s.trim()).filter(Boolean).map(name))
}

export function syntheticTakeaway(rows: SyntheticTmPoint[], season: number, name: (code: string) => string): SyntheticTakeaway {
  const out = pickLeader(rows, (r) => r.avg_skill_proxy_s, {
    better: 'higher',
    tieWithin: TIE_S,
    eligible: (r) => r.n_races >= MIN_RACES,
  })
  const closeCall = (best: SyntheticTmPoint): SyntheticTakeaway => ({
    headline: `Too close to call: no driver was clearly faster than their model teammate in ${season}.`,
    detail: `The best, ${name(best.driver_id)}, was within ${fmtSeconds(EVEN_S)} a lap of it or behind it. ${CAVEAT}`,
    thin: false,
  })
  switch (out.kind) {
    case 'empty':
      return { headline: `There are no teammate comparisons for ${season} yet.`, detail: `A driver needs at least ${MIN_RACES} comparable races. Try another season.`, thin: false }
    case 'thin':
      return {
        headline: `No driver has enough races in ${season} for a clear answer. ${name(out.best.driver_id)} compares best so far.`,
        detail: `Treat this as a hint, not a ranking. ${CAVEAT}`,
        thin: true,
      }
    case 'tie': {
      if (out.tied[0].avg_skill_proxy_s <= EVEN_S) return closeCall(out.tied[0])
      return {
        headline: `${joinNames(out.tied.map((r) => name(r.driver_id)))} are level for the biggest edge over a model teammate in ${season}: about ${fmtSeconds(out.tied[0].avg_skill_proxy_s)} a lap.`,
        detail: CAVEAT,
        thin: false,
      }
    }
    case 'single':
    case 'clear': {
      const lead = out.leader
      if (lead.avg_skill_proxy_s <= EVEN_S) return closeCall(lead)
      const next = out.kind === 'clear' && out.runnerUp.avg_skill_proxy_s > EVEN_S
        ? ` Next best: ${name(out.runnerUp.driver_id)}, about ${fmtSeconds(out.runnerUp.avg_skill_proxy_s)} a lap faster.`
        : ''
      return {
        headline: `${name(lead.driver_id)} beat the model teammate by the most in ${season}: about ${fmtSeconds(lead.avg_skill_proxy_s)} a lap.`,
        detail: `Compared with ${teammateNames(lead.teammate_driver_id, name)} over ${plural(lead.n_races, 'race')}.${next} ${CAVEAT}`,
        thin: false,
      }
    }
  }
}
