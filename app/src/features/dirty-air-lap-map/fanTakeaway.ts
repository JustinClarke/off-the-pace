// Fan headline for the Lap Air Map: who had the most laps that read as mainly dirty air. A lap with no air reading
// (null state) is never counted as clean air; when most laps are unread the answer is withheld. Pure.
import { joinNames, pickLeader, plural } from '../../ui/fan'
import type { LapAirStateRow } from './queries'

export interface DriverAir {
  driver_id: string
  /** Laps whose main reading is dirty air. */
  dirty: number
  /** Laps with any air reading. */
  measured: number
  /** All laps on record. */
  laps: number
}

/** Per-driver counts, most dirty-air laps first; ties keep the query order (as the heatmap rows do). */
export function airByDriver(rows: readonly LapAirStateRow[]): DriverAir[] {
  const map = new Map<string, DriverAir>()
  for (const r of rows) {
    const d = map.get(r.driver_id) ?? { driver_id: r.driver_id, dirty: 0, measured: 0, laps: 0 }
    d.laps += 1
    if (r.air_state_dominant != null) d.measured += 1
    if (r.air_state_dominant === 'dirty_air') d.dirty += 1
    map.set(r.driver_id, d)
  }
  return [...map.values()].sort((a, b) => b.dirty - a.dirty)
}

export interface LapMapTakeaway {
  headline: string
  detail: string
  thin: boolean
}

/** A race with fewer laps on record than this is too short to say who spent longest in traffic. */
export const MIN_RACE_LAPS = 10

const WHAT = 'A lap counts here when dirty air is the main reading for that lap.'

export function lapMapTakeaway(drivers: readonly DriverAir[], name: (code: string) => string): LapMapTakeaway {
  const laps = drivers.reduce((n, d) => n + d.laps, 0)
  const measured = drivers.reduce((n, d) => n + d.measured, 0)
  if (!laps) return { headline: 'There is no lap-by-lap air record for this race.', detail: 'Try another race.', thin: false }
  const longest = Math.max(...drivers.map((d) => d.laps))
  if (longest < MIN_RACE_LAPS) {
    return {
      headline: `Only ${plural(longest, 'lap')} of this race ${longest === 1 ? 'is' : 'are'} on record: too few to say who spent longest in dirty air.`,
      detail: 'This can happen when a race ran mostly behind the safety car or was cut short. Try another race.',
      thin: true,
    }
  }
  if (measured * 2 < laps) {
    return {
      headline: 'Too much of this race has no air reading to say who spent longest in dirty air.',
      detail: `Only ${measured.toLocaleString('en-GB')} of ${plural(laps, 'driver lap')} could be read. Try another race.`,
      thin: true,
    }
  }
  const out = pickLeader(drivers, (d) => d.dirty, { better: 'higher', eligible: (d) => d.measured > 0 })
  if (out.kind === 'empty' || out.kind === 'thin') {
    return { headline: 'No lap in this race has an air reading.', detail: 'Try another race.', thin: true }
  }
  const best = out.kind === 'tie' ? out.tied[0] : out.leader
  if (best.dirty === 0) {
    return { headline: 'No lap in this race reads as mainly dirty air.', detail: `${plural(measured, 'driver lap')} read. ${WHAT}`, thin: false }
  }
  switch (out.kind) {
    case 'single':
      return {
        headline: `${name(best.driver_id)} spent ${best.dirty} of ${plural(best.measured, 'lap')} in dirty air.`,
        detail: `Only one driver has readings, so there is nobody to compare against. ${WHAT}`,
        thin: true,
      }
    case 'tie': {
      const who = out.tied.map((d) => name(d.driver_id))
      const counts = joinNames(out.tied.map((d) => `${name(d.driver_id)} ${d.dirty} of ${d.measured}`))
      return {
        headline: who.length > 3
          ? `${who.length} drivers are level for the most laps in dirty air: ${best.dirty} each.`
          : `${joinNames(who)} spent the most laps in dirty air: ${best.dirty} each.`,
        detail: `${counts}. ${WHAT}`,
        thin: false,
      }
    }
    case 'clear':
      return {
        headline: `${name(out.leader.driver_id)} spent the most laps in dirty air: ${out.leader.dirty} of ${out.leader.measured}.`,
        detail: `${name(out.runnerUp.driver_id)} was next with ${out.runnerUp.dirty} of ${out.runnerUp.measured}. ${WHAT}`,
        thin: false,
      }
  }
}
