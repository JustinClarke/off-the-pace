// Fan headline for the team-averages page, from the car term (negative = faster than the field; only teams with a
// measured reading take part). The page has no likely range, so margins are a rough guide. Pure; see
// fanTakeaway.test.ts.
import { fasterSlower, fmtSeconds, joinNames, pickLeader, teamName } from '../../ui/fan'
import type { TeamAverageEntry } from './transform'

/** Figures closer than this print the same at two decimals, so they are called level. */
export const TIE_S = 0.005

export interface TeamAverageTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const relative = (s: number) => {
  const words = fasterSlower(s, 2, 'a lap')
  return words === 'level' ? 'level with the field' : `${words} than the field`
}

export function teamAverageTakeaway(entries: TeamAverageEntry[], season: number): TeamAverageTakeaway {
  const rough = 'There is no likely range on these averages, so treat small gaps as a rough guide.'
  const out = pickLeader(entries, (e) => e.car_s, { better: 'lower', tieWithin: TIE_S })
  const team = (e: TeamAverageEntry) => teamName(e.constructor)

  if (out.kind === 'empty' || out.kind === 'thin') {
    return {
      headline: `No team has a car reading for ${season} yet.`,
      detail: 'A blank reading means it was not measured. It does not mean zero. Try another season.',
      thin: false,
    }
  }
  if (out.kind === 'single') {
    return {
      headline: `${team(out.leader)} is the only team with a car reading for ${season}.`,
      detail: `It comes out ${relative(out.leader.car_s as number)}, with nobody to compare against.`,
      thin: true,
    }
  }
  if (out.kind === 'tie') {
    return {
      headline: `${joinNames(out.tied.map(team))} are level for the fastest car in ${season}, on average.`,
      detail: `Each comes out ${relative(out.tied[0].car_s as number)}. ${rough}`,
      thin: false,
    }
  }
  return {
    headline: `${team(out.leader)} had the fastest car in ${season} on average, about ${fmtSeconds(out.margin)} a lap clear of ${team(out.runnerUp)}.`,
    detail: `${team(out.leader)} comes out about ${relative(out.leader.car_s as number)}. ${rough}`,
    thin: false,
  }
}
