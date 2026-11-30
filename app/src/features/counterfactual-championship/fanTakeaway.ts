// Fan headline for the what-if championship. "Real finishes" are the finishing positions in the races the model
// counted, scored with the same points table: they are not the official standings, so no real champion is claimed.
// Pure; see fanTakeaway.test.ts.
import { fmtCount, joinNames, pickLeader, plural } from '../../ui/fan'
import type { ChampionshipEntry } from './transform'

/** The page's coverage rule: with fewer races than this the season total is flagged as unreliable. */
export const MIN_COVERAGE_RACES = 15

export interface ChampionshipTakeaway {
  headline: string
  detail: string
  thin: boolean
}

/** 1 + the number of values above `v`, so equal totals share a place. */
export function sharedRank(values: number[], v: number): number {
  return 1 + values.filter((x) => x > v).length
}

/**
 * Places moved from the order on real finishes to the order on model points (positive = up).
 * Null for a driver with no model points: a place among zeros says nothing.
 */
export function placesMoved(entries: ChampionshipEntry[], e: ChampionshipEntry): number | null {
  if (!(e.ghostPoints > 0)) return null
  return (
    sharedRank(entries.map((x) => x.actualPoints), e.actualPoints) -
    sharedRank(entries.map((x) => x.ghostPoints), e.ghostPoints)
  )
}

export function movedLabel(moved: number | null): string {
  if (moved === null) return 'no points in this car'
  if (moved === 0) return 'same place'
  return `${moved > 0 ? 'up' : 'down'} ${plural(Math.abs(moved), 'place')}`
}

function realSentence(entries: ChampionshipEntry[], modelLeaders: string[], name: (code: string) => string): string {
  const real = pickLeader(entries, (e) => e.actualPoints, { better: 'higher' })
  if (real.kind !== 'clear' && real.kind !== 'single' && real.kind !== 'tie') return ''
  const top = real.kind === 'tie' ? real.tied : [real.leader]
  if (!(top[0].actualPoints > 0)) return ''
  const same = top.length === 1 && modelLeaders.length === 1 && top[0].driver === modelLeaders[0]
  const who = joinNames(top.map((e) => name(e.driver)))
  return `On real finishes in the races counted, ${who} ${same ? 'also ' : ''}scored the most (not the official standings).`
}

export function championshipTakeaway(
  entries: ChampionshipEntry[],
  ctx: { team: string; season: number; coverageWarning: boolean },
  name: (code: string) => string,
): ChampionshipTakeaway {
  const car = `${ctx.season} ${ctx.team}`
  const shaky = ctx.coverageWarning
    ? ` Fewer than ${MIN_COVERAGE_RACES} races could be modelled, so the season total is shaky.`
    : ''
  const out = pickLeader(entries, (e) => e.ghostPoints, { better: 'higher' })

  if (out.kind === 'empty' || out.kind === 'thin') {
    return { headline: `No driver could be modelled in the ${car}.`, detail: 'Try another team or season.', thin: false }
  }
  const tied = out.kind === 'tie' ? out.tied : [out.leader]
  if (!(tied[0].ghostPoints > 0)) {
    return {
      headline: `In the ${car}, the model has no driver scoring a point.`,
      detail: `${realSentence(entries, [], name)}${shaky}`.trim(),
      thin: ctx.coverageWarning,
    }
  }

  const pts = fmtCount(tied[0].ghostPoints)
  const real = realSentence(entries, tied.map((e) => e.driver), name)

  if (out.kind === 'tie') {
    return {
      headline: `Put one at a time in the ${car}, ${joinNames(tied.map((e) => name(e.driver)))} score the same in the model.`,
      detail: `Each is on about ${pts} points. ${real}${shaky}`.trim(),
      thin: ctx.coverageWarning,
    }
  }

  const gap =
    out.kind === 'clear'
      ? `About ${pts} points, ${fmtCount(out.margin)} more than ${name(out.runnerUp.driver)}.`
      : `About ${pts} points. No other driver was modelled, so there is nobody to compare against.`
  const lead = tied[0]
  const next = out.kind === 'clear' ? out.runnerUp : null
  const uneven = next && next.racesCounted !== lead.racesCounted
    ? ` Races counted differ (${lead.racesCounted} for ${name(lead.driver)}, ${next.racesCounted} for ${name(next.driver)}), so the totals are not like for like.`
    : ''
  return {
    headline: `Put one at a time in the ${car}, ${name(lead.driver)} scores the most in the model.`,
    detail: `${gap}${uneven} ${real}${shaky}`.trim(),
    thin: ctx.coverageWarning || out.kind === 'single' || lead.racesCounted < MIN_COVERAGE_RACES,
  }
}
