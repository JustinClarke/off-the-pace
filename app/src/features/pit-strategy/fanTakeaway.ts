// Fan headline for the pit page: the most common number of stops and what the winner ran. These are observed tyre
// stints, not the model's judgement of the calls. Pure; see fanTakeaway.test.ts.
import { joinNames, plural } from '../../ui/fan'
import type { GanttStint } from '../../ui/charts/Gantt'
import { compoundName } from '../tyre-cliff-survival/fanCompounds'
import type { FanFinishRow } from './fanQueries'

/** With fewer cars than this there is no "typical" plan to speak of. */
export const MIN_DRIVERS = 5

export interface DriverStrategy {
  code: string
  /** Finishing position when classified; null when not classified or unknown. */
  finish: number | null
  stints: GanttStint[]
  /** Tyre changes seen: stints minus one. */
  stops: number
}

/** One entry per driver with stint data: classified cars in finishing order, then the rest by code. */
export function buildStrategies(stints: GanttStint[], results: FanFinishRow[] | null): DriverStrategy[] {
  const byDriver = new Map<string, GanttStint[]>()
  for (const s of stints) byDriver.set(s.driverId, [...(byDriver.get(s.driverId) ?? []), s])
  const finish = new Map(
    (results ?? []).flatMap((r) => (r.is_classified && r.finish_position != null ? [[r.driver_id, r.finish_position] as const] : [])),
  )
  return [...byDriver.entries()]
    .map(([code, list]) => ({
      code,
      finish: finish.get(code) ?? null,
      stints: [...list].sort((a, b) => a.stintNumber - b.stintNumber),
      stops: list.length - 1,
    }))
    .sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || a.code.localeCompare(b.code))
}

/** "1 stop", "no stops". After a red flag some changes cost no stop, so they are called tyre changes. */
export function stopWords(n: number, redFlag: boolean): string {
  const word = redFlag ? 'tyre change' : 'stop'
  return n === 0 ? `no ${word}s` : plural(n, word)
}

/** "Medium, then Hard"; null when no tyre type was recorded. */
export function tyreSequence(stints: GanttStint[]): string | null {
  if (!stints.some((s) => s.compound)) return null
  const names = stints.map((s) => (s.compound ? compoundName(s.compound) : 'an unrecorded tyre'))
  if (names.length === 1) return names[0]
  return `${names.slice(0, -1).join(', ')}, then ${names[names.length - 1]}`
}

export interface PitTakeaway {
  headline: string
  detail: string
  thin: boolean
  /** Most common stop count(s) and how many of the counted drivers used it. */
  common: number[]
  commonDrivers: number
  counted: number
  winner: DriverStrategy | null
}

export function pitTakeaway(
  strategies: DriverStrategy[],
  opts: { haveResults: boolean; redFlag: boolean },
  name: (code: string) => string,
): PitTakeaway {
  const { haveResults, redFlag } = opts
  // With results, count finishers only: a car that retired early made fewer stops for the wrong reason.
  const pool = haveResults ? strategies.filter((s) => s.finish !== null) : strategies
  const who = haveResults ? 'finishers' : 'drivers'
  const winner = strategies.find((s) => s.finish === 1) ?? null
  const base = { common: [] as number[], commonDrivers: 0, counted: pool.length, winner, thin: false }

  if (!pool.length) {
    return { ...base, headline: 'There is no tyre record to summarise for this race.', detail: 'Try another race.' }
  }

  const sequence = winner ? tyreSequence(winner.stints) : null
  const winnerLine = !winner
    ? ''
    : sequence
    ? `${name(winner.code)} won ${winner.stops === 0 ? 'without changing tyres, on' : 'on'} ${sequence}.`
    : `${name(winner.code)} won with ${stopWords(winner.stops, redFlag)}; the tyre types were not recorded.`
  const notes = [
    redFlag ? 'The race was stopped under a red flag, when tyres can be changed without a pit stop.' : '',
    !haveResults ? 'Race results are not available here, so this counts every driver and names no winner.' : '',
    haveResults && !winner ? 'The tyre record does not include the winner.' : '',
  ]

  if (pool.length < MIN_DRIVERS) {
    return {
      ...base,
      thin: true,
      headline: `Only ${plural(pool.length, haveResults ? 'finisher' : 'driver')} with a tyre record: too few to call a typical plan.`,
      detail: [winnerLine, ...notes].filter(Boolean).join(' '),
    }
  }

  const tally = new Map<number, number>()
  for (const s of pool) tally.set(s.stops, (tally.get(s.stops) ?? 0) + 1)
  const top = Math.max(...tally.values())
  const common = [...tally.entries()].filter(([, n]) => n === top).map(([stops]) => stops).sort((a, b) => a - b)

  let lead: string
  if (common.length > 1) {
    lead = `No single plan: ${joinNames(common.map((n) => stopWords(n, redFlag)))} were equally common.`
  } else if (top > pool.length / 2) {
    lead = `Most ${who} made ${stopWords(common[0], redFlag)}.`
  } else {
    lead = `The most common plan was ${stopWords(common[0], redFlag)}.`
  }
  const count = common.length > 1 ? `${top} ${who} each, out of ${pool.length}.` : `${top} of ${pool.length} ${who} did.`

  return {
    ...base,
    common,
    commonDrivers: top,
    headline: [lead, winnerLine].filter(Boolean).join(' '),
    detail: [count, ...notes].filter(Boolean).join(' '),
  }
}
