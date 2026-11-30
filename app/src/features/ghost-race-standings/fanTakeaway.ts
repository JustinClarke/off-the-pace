// Fan headline, cards and bars for the equal-car track record page. One eligibility rule serves all three: only
// drivers at or above the page's confidence floor are ranked, can lead, or appear on the top-three cards. The rest
// stay visible in a separate unranked list. If other ranked drivers sit inside the leader's likely range it is "too
// close to call". Pure; see fanTakeaway.test.ts.
import { fmtSeconds, isNum, joinNames, pickLeader, plural } from '../../ui/fan'
import { CONFIDENCE_FLOOR, type LeaderboardEntry } from './transform'

/** Figures closer than this print the same at two decimals, so they are called level. */
export const TIE_S = 0.005
/** Longest list of names in a headline before the rest become "N others". */
export const MAX_NAMED = 3
/** Fewest races that reach the confidence floor (confidence = races / (races + 5), so 2 races fall short). */
export const MIN_RACES_TO_RANK = 3

export interface GhostTakeaway {
  headline: string
  detail: string
  thin: boolean
  /** True when no single driver can be named: the others are inside the leader's likely range, or level. */
  close: boolean
  /** When `close`: the ids of the ranked drivers the data cannot separate, best first. Otherwise empty. */
  within: string[]
}

export const hasEnoughRaces = (e: LeaderboardEntry): boolean => e.confidence >= CONFIDENCE_FLOOR

export interface GhostRow {
  entry: LeaderboardEntry
  /** Seconds a lap behind the best ranked figure; negative only for an unranked driver who estimates better. */
  gapS: number
}

/**
 * The page's one ordering: ranked drivers (enough races) best first, then the rest. Gaps are measured from the best
 * ranked figure, or from the best figure shown when nobody can be ranked. Drivers with no estimate are only counted.
 */
export function ghostStandingRows(entries: LeaderboardEntry[]): { ranked: GhostRow[]; unranked: GhostRow[]; noEstimate: number } {
  const usable = entries.filter((e) => isNum(e.affinityS)).sort((a, b) => a.affinityS - b.affinityS)
  const eligible = usable.filter(hasEnoughRaces)
  const base = (eligible[0] ?? usable[0])?.affinityS ?? 0
  const toRow = (entry: LeaderboardEntry): GhostRow => ({ entry, gapS: entry.affinityS - base })
  return {
    ranked: eligible.map(toRow),
    unranked: usable.filter((e) => !hasEnoughRaces(e)).map(toRow),
    noEstimate: entries.length - usable.length,
  }
}

export function listNames(names: string[]): string {
  if (names.length <= MAX_NAMED + 1) return joinNames(names)
  return joinNames([...names.slice(0, MAX_NAMED), plural(names.length - MAX_NAMED, 'other')])
}

export function ghostTakeaway(
  entries: LeaderboardEntry[],
  where: { circuit: string; era: string },
  name: (code: string) => string,
): GhostTakeaway {
  const at = `${where.circuit} (${where.era})`
  const model = 'An estimate with the car modelled out, not a verdict.'
  const out = pickLeader(entries, (e) => e.affinityS, { better: 'lower', tieWithin: TIE_S, eligible: hasEnoughRaces })

  if (out.kind === 'empty') {
    return { headline: `There is no driver record for ${at} yet.`, detail: 'Try another circuit or era.', thin: false, close: false, within: [] }
  }
  if (out.kind === 'thin') {
    return {
      headline: `Too few races at ${at} to name a leader. ${name(out.best.driverId)} has the best figure so far.`,
      detail: `Nobody shown has raced here often enough, so treat the order as a hint. ${model}`,
      thin: true,
      close: false,
      within: [],
    }
  }

  const leader = out.kind === 'tie' ? out.tied[0] : out.leader
  // Drivers with too few races whose figure is better than the named leader's: say so rather than hide it.
  const ahead = entries.filter((e) => !hasEnoughRaces(e) && e.affinityS < leader.affinityS - TIE_S)
  const aheadNote = ahead.length
    ? ` ${listNames(ahead.map((e) => name(e.driverId)))} ${ahead.length === 1 ? 'has' : 'have'} a better figure but too few races to be ranked.`
    : ''

  if (out.kind === 'single') {
    return {
      headline: `${name(leader.driverId)} is the only driver with enough races at ${at} to rank.`,
      detail: `There is nobody to compare against. ${model}${aheadNote}`,
      thin: true,
      close: false,
      within: [],
    }
  }

  const eligible = entries.filter(hasEnoughRaces).sort((a, b) => a.affinityS - b.affinityS)
  const second = eligible.find((e) => e.driverId !== leader.driverId) as LeaderboardEntry
  const margin = second.affinityS - leader.affinityS
  const hasRange = isNum(leader.ciHighS)
  const level = out.kind === 'tie' ? out.tied : [leader]
  const within = eligible.filter(
    (e) => level.includes(e) || (hasRange && e.affinityS <= leader.ciHighS),
  )

  if (within.length > 1) {
    const names = within.map((e) => name(e.driverId))
    const headline =
      names.length === 2
        ? `Too close to call at ${at} between ${names[0]} and ${names[1]}.`
        : `Too close to call at ${at}: ${listNames(names)}.`
    const gap =
      margin <= TIE_S
        ? `${name(leader.driverId)} and ${name(second.driverId)} have the same best estimate.`
        : `${name(leader.driverId)} has the best estimate and ${name(second.driverId)}'s is ${fmtSeconds(margin)} a lap behind it.`
    const range = hasRange
      ? ` ${names.length === 2 ? 'Both' : `All ${names.length}`} sit inside the leader's likely range, so the data cannot separate them.`
      : ''
    return {
      headline,
      detail: `${gap}${range} ${model}${aheadNote}`,
      thin: false,
      close: true,
      within: within.map((e) => e.driverId),
    }
  }

  return {
    headline: `In equal cars, the model puts ${name(leader.driverId)} first at ${at}, about ${fmtSeconds(margin)} a lap clear of ${name(second.driverId)}.`,
    detail: `${
      hasRange
        ? `The gap is bigger than the likely range around ${name(leader.driverId)}'s figure.`
        : 'There is no likely range for this figure, so treat the margin as a rough guide.'
    } ${model}${aheadNote}`,
    thin: false,
    close: false,
    within: [],
  }
}
