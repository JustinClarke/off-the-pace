// Fan headline for "The car, unmasked". Pace is the estimated car contribution to lap time (negative = faster).
// If the leader's likely range overlaps the runner-up's, it is "too close to call". Pure; see fanTakeaway.test.ts.
import { fmtSeconds, isNum, joinNames, pickLeader, plural, teamName } from '../../ui/fan'
import type { PaceMode } from './queries'
import { hasEstimate, type ConstructorPaceEntry } from './transform'

/** Figures closer than this print the same at two decimals, so they are called level. */
export const TIE_S = 0.005
/** The page's rule: a season figure needs this many races to carry a likely range. */
export const MIN_RANGE_RACES = 3

export interface PaceTakeaway {
  headline: string
  detail: string
  thin: boolean
  close: boolean
}

export interface PaceContext {
  mode: PaceMode
  /** true: season average; false: one race. */
  season: boolean
  /** "the 2025 season" or the circuit name of the race. */
  where: string
}

const finiteRange = (e: ConstructorPaceEntry) => isNum(e.ci_low_s) && isNum(e.ci_high_s)

export function paceTakeaway(entries: ConstructorPaceEntry[], ctx: PaceContext): PaceTakeaway {
  const when = ctx.season ? `over ${ctx.where}` : `at ${ctx.where}`
  const onWhat = ctx.mode === 'qualifying' ? 'in qualifying' : 'on race pace'
  const model = 'An estimate of the car with driver, tyres, fuel and conditions modelled out.'
  const estimated = entries.filter(hasEstimate)
  const out = pickLeader(estimated, (e) => e.pace_s, { better: 'lower', tieWithin: TIE_S })
  const team = (e: ConstructorPaceEntry) => teamName(e.constructor)

  if (out.kind === 'empty' || out.kind === 'thin') {
    return {
      headline: `There is no car estimate ${onWhat} ${when} yet.`,
      detail: 'Try the season average, another race or another season.',
      thin: false,
      close: false,
    }
  }
  if (out.kind === 'single') {
    return {
      headline: `${team(out.leader)} is the only team with a car estimate ${onWhat} ${when}.`,
      detail: `There is nobody to compare against. ${model}`,
      thin: true,
      close: false,
    }
  }

  const lead = out.kind === 'tie' ? out.tied[0] : out.leader
  const second = out.kind === 'tie' ? out.tied[1] : out.runnerUp
  const margin = Math.abs(second.pace_s - lead.pace_s)
  const bothRanges = finiteRange(lead) && finiteRange(second)
  const overlaps = (e: ConstructorPaceEntry) =>
    finiteRange(lead) && finiteRange(e) && (e.ci_low_s as number) <= (lead.ci_high_s as number)
  const noRange = ctx.season
    ? `With fewer than ${MIN_RANGE_RACES} races there is no likely range, so treat the margin as a rough guide.`
    : 'There is no likely range here, so treat the margin as a rough guide.'

  if (out.kind === 'tie' || (bothRanges && overlaps(second))) {
    const level = out.kind === 'tie' ? out.tied : [lead]
    const group = estimated.filter((e) => e === lead || level.includes(e) || overlaps(e))
    const names = group.sort((a, b) => a.pace_s - b.pace_s).map(team)
    const who = names.length > 4 ? joinNames([...names.slice(0, 3), plural(names.length - 3, 'other')]) : joinNames(names)
    const gap =
      margin <= TIE_S
        ? `${team(lead)} and ${team(second)} have the same best estimate.`
        : `${team(lead)} has the best estimate and ${team(second)}'s is ${fmtSeconds(margin)} a lap behind it.`
    return {
      headline: `Too close to call ${onWhat} ${when}: ${who}.`,
      detail: `${gap} ${bothRanges ? 'Their likely ranges overlap, so the data cannot separate them.' : noRange} ${model}`,
      thin: !bothRanges,
      close: true,
    }
  }

  return {
    headline: `${team(lead)} had the fastest car ${onWhat} ${when}, about ${fmtSeconds(margin)} a lap clear of ${team(second)}.`,
    detail: `${bothRanges ? 'Their likely ranges do not overlap.' : noRange} ${model}`,
    thin: !bothRanges,
    close: false,
  }
}
