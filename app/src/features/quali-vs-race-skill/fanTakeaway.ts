// Fan headline for the Saturday-or-Sunday page. Pure; see fanTakeaway.test.ts.
//
// Sign: `delta_s` is the race figure minus the qualifying figure, and positive figures are slower
// (int_qualifying_decomposed.sql). So a positive delta leans to Saturday and a negative one to Sunday.
// Fan view works from `delta_s` and does not read the transform's `specialist` label.
//
// Nearly every driver's raw delta has the same sign (the two sessions are measured against different reference
// laps), so each driver is compared with the typical (median) driver of the season.
import { fmtSeconds, joinNames, pickLeader, plural } from '../../ui/fan'
import type { QualiRacePoint } from './transform'

/** The query only returns drivers with at least this many weekends (HAVING COUNT(*) >= 3). */
export const MIN_WEEKENDS = 3
/** Leans within this of the strongest one are called level (seconds a lap). */
export const TIE_S = 0.01

export interface Lean {
  driver_id: string
  weekends: number
  /** Seconds a lap against the typical driver: positive leans to Sunday, negative to Saturday. */
  sunday_s: number
  /** True when one extreme weekend decides the figure: shown, but never ranked or named. */
  oneOff?: boolean
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

const eligiblePoint = (p: { n_races: number }) => p.n_races >= MIN_WEEKENDS

/**
 * Drivers whose average moves by more than the page's specialist line when their single most influential weekend is
 * taken out. Nothing is recalculated for the page: such a figure is just not treated as that driver's habit.
 */
export function oneWeekendDrivers(
  weekends: readonly { driver_id: string; delta_s: number | null }[],
  threshold: number,
): Set<string> {
  const byDriver = new Map<string, number[]>()
  for (const w of weekends) {
    if (w.delta_s === null || !Number.isFinite(w.delta_s)) continue
    byDriver.set(w.driver_id, [...(byDriver.get(w.driver_id) ?? []), w.delta_s])
  }
  const out = new Set<string>()
  for (const [id, values] of byDriver) {
    if (values.length < 2) continue
    const sum = values.reduce((a, b) => a + b, 0)
    const mean = sum / values.length
    if (values.some((v) => Math.abs(mean - (sum - v) / (values.length - 1)) > threshold)) out.add(id)
  }
  return out
}

/** Each driver's lean against the median of the eligible drivers, most Sunday-leaning first. */
export function leans(points: readonly QualiRacePoint[], oneOff: ReadonlySet<string> = new Set()): Lean[] {
  const usable = points.filter((p) => Number.isFinite(p.delta_s))
  if (!usable.length) return []
  const eligible = usable.filter(eligiblePoint)
  const base = median((eligible.length ? eligible : usable).map((p) => p.delta_s))
  return usable
    .map((p) => ({ driver_id: p.driver_id, weekends: p.n_races, sunday_s: base - p.delta_s, ...(oneOff.has(p.driver_id) ? { oneOff: true } : {}) }))
    .sort((a, b) => b.sunday_s - a.sunday_s)
}

export function leanLabel(sunday_s: number): string {
  if (Number(Math.abs(sunday_s).toFixed(2)) === 0) return 'typical'
  return `${fmtSeconds(sunday_s)} to ${sunday_s > 0 ? 'Sunday' : 'Saturday'}`
}

export interface QualiRaceTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const CAVEAT = 'A model estimate of how each driver’s race form and qualifying form compare, not a verdict on who is better.'

export function qualiRaceTakeaway(
  rows: readonly Lean[],
  threshold: number,
  season: number,
  name: (code: string) => string,
): QualiRaceTakeaway {
  const eligible = (r: Lean) => r.weekends >= MIN_WEEKENDS && !r.oneOff
  const skipped = rows.filter((r) => r.oneOff).map((r) => name(r.driver_id))
  const skippedNote = skipped.length
    ? `Not named, because one extreme weekend decides ${skipped.length === 1 ? 'the figure' : 'the figures'}: ${joinNames(skipped)}.`
    : ''
  const opts = { tieWithin: TIE_S, eligible }
  const sun = pickLeader(rows, (r) => r.sunday_s, { ...opts, better: 'higher' })
  if (sun.kind === 'empty') {
    return { headline: `There are no drivers to compare for ${season} yet.`, detail: `Each driver needs at least ${MIN_WEEKENDS} weekends.`, thin: false }
  }
  if (sun.kind === 'thin') {
    return {
      headline: `No driver has enough ${season} weekends to say who is stronger on Saturday or Sunday.`,
      detail: `Each driver needs at least ${MIN_WEEKENDS} weekends. ${CAVEAT}`,
      thin: true,
    }
  }
  if (sun.kind === 'single') {
    return {
      headline: `Only ${name(sun.leader.driver_id)} has enough ${season} weekends, so there is nobody to compare against.`,
      detail: `Each driver needs at least ${MIN_WEEKENDS} weekends. ${CAVEAT}`,
      thin: true,
    }
  }
  const sat = pickLeader(rows, (r) => r.sunday_s, { ...opts, better: 'lower' })
  const top = sun.kind === 'tie' ? sun.tied : [sun.leader]
  const bottom = sat.kind === 'tie' ? sat.tied : sat.kind === 'clear' ? [sat.leader] : []
  const spread = top[0].sunday_s - (bottom[0]?.sunday_s ?? top[0].sunday_s)
  if (spread <= TIE_S) {
    return { headline: `Too close to call: every driver has much the same Saturday and Sunday balance in ${season}.`, detail: CAVEAT, thin: false }
  }

  const rounds = (v: number) => Number(Math.abs(v).toFixed(2)) > 0
  const hasSunday = top[0].sunday_s > 0 && rounds(top[0].sunday_s)
  const hasSaturday = bottom[0].sunday_s < 0 && rounds(bottom[0].sunday_s)
  const names = (list: Lean[]) => joinNames(list.map((r) => name(r.driver_id)))

  const sundayPart = hasSunday
    ? `${names(top)} ${top.length > 1 ? 'gain' : 'gains'} the most on Sunday`
    : 'Nobody leans to Sunday more than the typical driver'
  const specialist = hasSaturday && -bottom[0].sunday_s > threshold
  const saturdayPart = !hasSaturday
    ? 'nobody leans to Saturday more than the typical driver'
    : specialist
      ? `${names(bottom)} ${bottom.length > 1 ? 'are the Saturday specialists' : 'is the Saturday specialist'}`
      : `${names(bottom)} ${bottom.length > 1 ? 'lean' : 'leans'} most to Saturday`

  const named = [...(hasSunday ? top : []), ...(hasSaturday ? bottom : [])]
  const sizes = [
    hasSunday ? `about ${fmtSeconds(top[0].sunday_s)} a lap towards Sunday for ${names(top)}` : '',
    hasSaturday ? `about ${fmtSeconds(bottom[0].sunday_s)} a lap towards Saturday for ${names(bottom)}` : '',
  ].filter(Boolean)
  const clear = named.filter((r) => Math.abs(r.sunday_s) > threshold)
  const strength = clear.length === 0
    ? `Nobody named here is more than ${fmtSeconds(threshold)} from typical, so read these as leans rather than clear specialisms.`
    : ''
  const counts = named.map((r) => `${plural(r.weekends, 'weekend')} for ${name(r.driver_id)}`)

  return {
    headline: `${sundayPart}; ${saturdayPart}.`,
    detail: [
      `Against the typical driver in ${season}, the tilt is ${joinNames(sizes)}.`,
      strength,
      `Based on ${joinNames(counts)}.`,
      skippedNote,
    ].filter(Boolean).join(' '),
    thin: false,
  }
}
