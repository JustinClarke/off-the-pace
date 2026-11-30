// Fan headline for the Rain King page, computed from the shrunk wet advantage. Pure; see fanTakeaway.test.ts.
import { fmtSeconds, joinNames, pickLeader, plural } from '../../ui/fan'
import type { WetSpecialistRow } from './transform'

/** Below this the estimate is mostly prior (fewer than ~6 wet races at SHRINK_K = 6): it cannot lead. */
export const RELIABLE_WEIGHT = 0.5
/** Gaps smaller than this between first and second are called a tie (shrunk seconds). */
export const TIE_S = 0.01

export interface WetTakeaway {
  headline: string
  detail: string
  thin: boolean
}

export function wetTakeaway(rows: WetSpecialistRow[], name: (code: string) => string): WetTakeaway {
  const out = pickLeader(rows, (r) => r.wet_advantage_s, {
    better: 'higher',
    tieWithin: TIE_S,
    eligible: (r) => r.sample_weight >= RELIABLE_WEIGHT,
  })
  // The figure behind this page is the gap to a model teammate, averaged over laps with no rain recorded, in races
  // where rain was recorded at some point (fct_driver_skill_features). So it is not pace in falling rain.
  const caveat = 'Estimated against a model teammate and pulled toward zero for drivers with few races with rain. In those races only laps with no rain recorded are measured, so this is not pace in falling rain.'
  switch (out.kind) {
    case 'empty':
      return { headline: 'There are no drivers with enough races with and without rain to compare yet.', detail: 'Each driver needs at least 4 races with rain and 5 without.', thin: false }
    case 'thin':
      return {
        headline: `No driver has enough races with rain for a clear answer. ${name(out.best.driver_id)} looks best so far.`,
        detail: `Treat this as a hint, not a ranking. ${caveat}`,
        thin: true,
      }
    case 'tie':
      return {
        headline: `${joinNames(out.tied.map((r) => name(r.driver_id)))} are level for the biggest gain in races with rain.`,
        detail: caveat,
        thin: false,
      }
    case 'single':
    case 'clear': {
      const lead = out.leader
      if (lead.wet_advantage_s <= 0) {
        return {
          headline: `Nobody does better in races with rain: even the best, ${name(lead.driver_id)}, is no quicker than in dry races.`,
          detail: caveat,
          thin: false,
        }
      }
      return {
        headline: `${name(lead.driver_id)} gains the most in races with rain: about ${fmtSeconds(lead.wet_advantage_s)} a lap better against a model teammate than in dry races.`,
        detail: `Based on ${plural(lead.wet_races, 'race')} with rain. ${caveat}`,
        thin: false,
      }
    }
  }
}
