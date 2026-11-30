// Fan headline for Party Mode: which team is clearly stronger in qualifying than in the race. Only teams the page
// itself labels (gap beyond 0.15s and clear of zero) can be named as a verdict. Pure; see fanTakeaway.test.ts.
import { fmtSeconds, isNum, joinNames, pickLeader, rankBy, teamName } from '../../ui/fan'
import type { PartyModeEntry } from './transform'

export interface PartyTakeaway {
  headline: string
  detail: string
  thin: boolean
}

/** Gap to the hundredth, as Fan view shows it, so teams that read the same are called level. */
const gap = (e: PartyModeEntry) => (e.delta_s == null ? null : Math.round(e.delta_s * 100) / 100)

/**
 * @param where  "in the 2025 season" or "at Monza"
 * @param season true for the season view (needs 3+ races per team before any call)
 */
export function partyTakeaway(entries: PartyModeEntry[], where: string, season: boolean): PartyTakeaway {
  const rows = entries.filter((e) => isNum(e.delta_s))
  if (!rows.length) {
    return { headline: `No team has both a qualifying and a race estimate ${where}.`, detail: '', thin: false }
  }
  if (!rows.some((e) => e.mode !== null)) {
    return {
      headline: `There is not enough to call who turns it up for qualifying ${where}.`,
      detail: season ? 'A team needs at least 3 races with both estimates.' : 'The gaps here have no likely range, so none can be judged.',
      thin: true,
    }
  }

  const estimate = 'Estimated from modelled qualifying and race pace.'
  // The other way round: the team the data clearly shows as stronger on race day.
  const sunday = rankBy(rows.filter((e) => e.mode === 'race'), gap, 'higher')[0]
  const sundayLine = sunday
    ? `Clearly the other way: ${teamName(sunday.constructor)}, about ${fmtSeconds(sunday.delta_s!)} a lap stronger on race day.`
    : ''

  const out = pickLeader(rows, gap, { better: 'lower', eligible: (e) => e.mode === 'party' })
  switch (out.kind) {
    case 'empty':
      return { headline: `No team has both a qualifying and a race estimate ${where}.`, detail: '', thin: false }
    case 'thin': {
      const best = out.best
      const lean =
        gap(best)! < 0
          ? `${teamName(best.constructor)} leans furthest toward qualifying, but not clearly enough to call.`
          : ''
      return {
        headline: `No party to report: no team is clearly stronger in qualifying than in the race ${where}.`,
        detail: [lean, sundayLine, estimate].filter(Boolean).join(' '),
        thin: false,
      }
    }
    case 'tie':
      return {
        headline: `${joinNames(out.tied.map((e) => teamName(e.constructor)))} share the party crown ${where}.`,
        detail: [
          `Each is about ${fmtSeconds(out.tied[0].delta_s!)} a lap stronger against the field in qualifying than in the race.`,
          sundayLine,
          estimate,
        ].filter(Boolean).join(' '),
        thin: false,
      }
    case 'single':
    case 'clear': {
      const lead = out.leader
      return {
        headline: `${teamName(lead.constructor)} turns it up the most for qualifying ${where}.`,
        detail: [
          `About ${fmtSeconds(lead.delta_s!)} a lap stronger against the field in qualifying than in the race.`,
          sundayLine,
          estimate,
        ].filter(Boolean).join(' '),
        thin: false,
      }
    }
  }
}
