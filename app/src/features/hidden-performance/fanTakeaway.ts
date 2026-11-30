// Fan headlines for the hidden-performance page, in finishing places (the page holds no points). A drive's
// "shortfall" is the page's adjusted delta: model place minus real place, measured against what is usual for that
// driver's team in the same chosen car. Negative = further short. Pure; see fanTakeaway.test.ts.
import { isNum, pickLeader, plural, rankBy, teamName } from '../../ui/fan'
import type { HiddenPerformanceEntry, SeasonEntry } from './transform'

/** Shortfalls closer than this print the same at one decimal, so they are called level. */
export const TIE_PLACES = 0.05
/** The page's default "Min races": a season average on fewer races cannot be named. */
export const MIN_SEASON_RACES = 3

export interface HiddenTakeaway {
  headline: string
  detail: string
  thin: boolean
  close: boolean
}

export type ShortDrive = HiddenPerformanceEntry & { adjustedDelta: number }
/** A season row that has a mean to rank on. */
export type ShortSeason = SeasonEntry & { meanAdjustedDelta: number }

/** "about 7 places" style whole places; anything under one reads as such. */
export function wholePlaces(v: number): string {
  const r = Math.round(Math.abs(v))
  return r < 1 ? 'under a place' : plural(r, 'place')
}

export function onePlace(v: number): string {
  const s = Math.abs(v).toFixed(1)
  return `${s} ${s === '1.0' ? 'place' : 'places'}`
}

const team = (id: string | null) => (id ? teamName(id) : 'their team')

/**
 * Where the drive's team usually sits against the model (raw delta minus adjusted delta), and so how a "7 places
 * lower" drive can be "18 places short" for a team that normally beats the model by 11.
 */
export function usualSentence(d: ShortDrive): string {
  const usual = d.delta - d.adjustedDelta
  const n = Math.round(Math.abs(usual))
  const where = n === 0
    ? 'about where the model has them'
    : `about ${plural(n, 'place')} ${usual > 0 ? 'better' : 'worse'} than the model has them`
  return `${team(d.team)} drivers usually finish ${where} in this car, so this drive is about ${wholePlaces(d.adjustedDelta)} short of that.`
}

/** Drives that finished lower than the model had them AND further short than is usual for their team. */
export function shortDrives(entries: HiddenPerformanceEntry[]): ShortDrive[] {
  const hits = entries.filter((e): e is ShortDrive => e.delta < 0 && isNum(e.adjustedDelta) && e.adjustedDelta < 0)
  return rankBy(hits, (e) => e.adjustedDelta, 'lower')
}

/** Season rows that sit further short of the model than is usual for their team, furthest first. */
export function shortSeasons(entries: SeasonEntry[]): ShortSeason[] {
  const hits = entries.filter((e): e is ShortSeason => isNum(e.meanAdjustedDelta) && e.meanAdjustedDelta < 0)
  return rankBy(hits, (e) => e.meanAdjustedDelta, 'lower')
}

export function hiddenRaceTakeaway(
  entries: HiddenPerformanceEntry[],
  ctx: { car: string },
  name: (code: string) => string,
): HiddenTakeaway {
  const caveat = 'A model pointer to a race worth rewatching, not a ruling.'
  const drives = shortDrives(entries)
  const out = pickLeader(drives, (e) => e.adjustedDelta, { better: 'lower', tieWithin: TIE_PLACES })

  if (out.kind === 'empty' || out.kind === 'thin') {
    return {
      headline: entries.length
        ? `No drive finished clearly lower than the model expected with the ${ctx.car} as the yardstick.`
        : `There are no drives to compare with the ${ctx.car} yet.`,
      detail: 'Try another team car or season.',
      thin: false,
      close: false,
    }
  }

  const lead = out.kind === 'tie' ? out.tied[0] : out.leader
  const label = (e: ShortDrive) => `${name(e.driver)} at ${e.race}`
  const facts = `In the ${ctx.car}, the model had ${name(lead.driver)} P${lead.predicted}; the real finish was P${lead.actual}, ${wholePlaces(lead.delta)} lower. ${usualSentence(lead)}`
  const second = drives[1]
  const level = out.kind === 'tie' ? out.tied : [lead]
  const se = lead.finishPosSe
  const within = drives.filter(
    (e) => level.includes(e) || (isNum(se) && e.adjustedDelta - lead.adjustedDelta <= se),
  )

  if (within.length > 1) {
    const others = within.length - 2
    return {
      headline: `Too close to call: ${label(within[0])} and ${label(within[1])}${others > 0 ? `, plus ${plural(others, 'other drive')},` : ''} fell furthest short of the model.`,
      detail: `${facts} The gap between them is within the model's give-or-take. ${caveat}`,
      thin: false,
      close: true,
    }
  }

  if (!second) {
    return {
      headline: `${name(lead.driver)}'s drive at ${lead.race} is the only one that fell short of the model.`,
      detail: `${facts} ${caveat}`,
      thin: false,
      close: false,
    }
  }

  return {
    headline: `Compared with their team's usual, ${name(lead.driver)}'s drive at ${lead.race} fell furthest short of the model.`,
    detail: `${facts}${isNum(se) ? '' : ' There is no give-or-take for this one, so treat the margin as a rough guide.'} ${caveat}`,
    thin: false,
    close: false,
  }
}

export function hiddenSeasonTakeaway(
  entries: SeasonEntry[],
  ctx: { season: number },
  name: (code: string) => string,
): HiddenTakeaway {
  const caveat = 'A model pointer to races worth rewatching, not a ruling.'
  const rows = shortSeasons(entries)
  const out = pickLeader(rows, (e) => e.meanAdjustedDelta, {
    better: 'lower',
    tieWithin: TIE_PLACES,
    eligible: (e) => e.nRaces >= MIN_SEASON_RACES,
  })

  if (out.kind === 'empty') {
    return {
      headline: entries.length
        ? `Nobody fell further short of the model than their team usually does in ${ctx.season}.`
        : `There are no season figures to compare for ${ctx.season} yet.`,
      detail: 'Try another team car, or lower the minimum number of races.',
      thin: false,
      close: false,
    }
  }
  if (out.kind === 'thin') {
    return {
      headline: `Too few races for a season answer in ${ctx.season}. ${name(out.best.driver)} tops the list so far.`,
      detail: `Based on only ${plural(out.best.nRaces, 'race')}, so treat it as a hint. ${caveat}`,
      thin: true,
      close: false,
    }
  }

  const lead = out.kind === 'tie' ? out.tied[0] : out.leader
  const figure = `${name(lead.driver)}: about ${onePlace(lead.meanAdjustedDelta)} a race further short of the model than is usual for ${team(lead.team)}, over ${plural(lead.nRaces, 'race')}.`

  if (out.kind === 'single') {
    return {
      headline: `Over ${ctx.season}, only ${name(lead.driver)} fell further short of the model than their team usually does.`,
      detail: `${figure} ${caveat}`,
      thin: false,
      close: false,
    }
  }

  const second = out.kind === 'tie' ? out.tied[1] : out.runnerUp
  const margin = Math.abs(second.meanAdjustedDelta - lead.meanAdjustedDelta)
  const spread = lead.sdAdjustedDelta
  if (out.kind === 'tie' || (isNum(spread) && margin <= spread)) {
    return {
      headline: `Too close to call for ${ctx.season}: ${name(lead.driver)} and ${name(second.driver)} head the list of drivers who fell short.`,
      detail: `${figure}${
        isNum(spread) ? ` Results swing by about ${onePlace(spread)} from race to race, more than the gap to ${name(second.driver)}.` : ''
      } ${caveat}`,
      thin: false,
      close: true,
    }
  }

  return {
    headline: `Over ${ctx.season}, ${name(lead.driver)} fell furthest short of the model compared with their team's usual.`,
    detail: `${figure}${isNum(spread) ? '' : ' There is no race-to-race spread, so treat the margin as a rough guide.'} ${caveat}`,
    thin: false,
    close: false,
  }
}
