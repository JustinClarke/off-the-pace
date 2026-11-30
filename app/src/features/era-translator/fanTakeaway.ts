// Fan headline for the Era Translator page. Every season is rated on one scale (the driver's lap-by-lap gap to their
// teammate, negative = faster) and no adjustment is added for the 2022 rule change, so there is no "before and after"
// ranking to compare: the headline names the biggest margin of the chosen season. Pure; see fanTakeaway.test.ts.
import { fmtSeconds, joinNames, pickLeader, plural } from '../../ui/fan'
import type { EraRankRow } from './transform'

/** The query's own floor: a season needs 5 races to be rated. */
export const MIN_RACES = 5
/** Ratings this close read the same at two decimals, so they are level. */
export const TIE_S = 0.005
/** The page's own colour band (ratingClass): inside this, neither clearly faster nor slower than the teammate. */
export const EVEN_S = 0.1

export interface EraTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const CAVEAT = 'Each driver is measured against their own teammate in the same car, so the number depends on who that teammate was.'

/** "0.77s to 1.19s faster" from a likely range on the gap scale (negative = faster). */
export function likelyRange(low: number, high: number): string {
  if (high < 0) return `${fmtSeconds(high)} to ${fmtSeconds(low)} faster`
  if (low > 0) return `${fmtSeconds(low)} to ${fmtSeconds(high)} slower`
  return `${fmtSeconds(low)} faster to ${fmtSeconds(high)} slower`
}

export function eraTakeaway(rows: EraRankRow[], season: number, name: (code: string) => string): EraTakeaway {
  const out = pickLeader(rows, (r) => r.era_adjusted_rating, {
    better: 'lower',
    tieWithin: TIE_S,
    eligible: (r) => r.n_races >= MIN_RACES,
  })
  switch (out.kind) {
    case 'empty':
      return { headline: `There are no rated drivers for ${season} yet.`, detail: `A driver needs at least ${MIN_RACES} races to be rated. Try another season.`, thin: false }
    case 'thin':
      return {
        headline: `No driver has enough races in ${season} for a clear answer. ${name(out.best.driver_id)} looks furthest ahead of a teammate so far.`,
        detail: `Treat this as a hint, not a ranking. ${CAVEAT}`,
        thin: true,
      }
    case 'tie':
      return {
        headline: `Too close to call: ${joinNames(out.tied.map((r) => name(r.driver_id)))} had the biggest margins over a teammate in ${season}.`,
        detail: CAVEAT,
        thin: false,
      }
    case 'single':
    case 'clear': {
      const lead = out.leader
      const who = name(lead.driver_id)
      if (lead.era_adjusted_rating >= 0) {
        return { headline: `No rated driver was faster than their teammate in ${season}.`, detail: CAVEAT, thin: false }
      }
      const margin = fmtSeconds(lead.era_adjusted_rating)
      const range = `Likely range for ${who}: ${likelyRange(lead.ci_low, lead.ci_high)}, from ${plural(lead.n_races, 'race')}.`
      // Anyone whose likely range reaches the leader's could really be ahead.
      const close = rows.filter((r) => r !== lead && r.n_races >= MIN_RACES && r.ci_low <= lead.ci_high)
      if (close.length) {
        const challengers = close.length <= 2 ? joinNames(close.map((r) => name(r.driver_id))) : `${close.length} other drivers`
        return {
          headline: `Too close to call in ${season}: ${who} has the biggest margin over a teammate, about ${margin} a lap, but ${challengers} could be level.`,
          detail: `${range} ${CAVEAT}`,
          thin: false,
        }
      }
      const zero = lead.ci_high >= 0 ? ' That range includes no gap at all.' : ''
      return {
        headline: `${who} had the biggest margin over a teammate in ${season}: about ${margin} a lap.`,
        detail: `${range}${zero} ${CAVEAT}`,
        thin: false,
      }
    }
  }
}
