// Fan figures and headline for the Driver Consistency page. The query returns one row per driver per race, so this
// rolls them up to one row per driver for the season (weighted by clean laps), then names the steadiest driver.
// Lower spread = steadier. Pure; see fanTakeaway.test.ts.
import { fmtSeconds, joinNames, pickLeader, plural } from '../../ui/fan'
import type { ConsistencyPoint } from './transform'

/** A driver needs this many races to be named the most consistent. */
export const MIN_RACES = 3
/** Spreads this close read the same at two decimals, so they are level. */
export const TIE_S = 0.005

export interface DriverSpread {
  driver_id: string
  /** Clean-lap weighted mean of the per-race lap-to-lap spread, seconds. */
  spread_s: number
  /** Clean-lap weighted mean lap against what the model expects, seconds; negative = faster. */
  mean_s: number
  races: number
  laps: number
  teams: string[]
}

export function aggregateByDriver(points: readonly ConsistencyPoint[]): DriverSpread[] {
  const acc = new Map<string, { spread: number; mean: number; races: number; laps: number; teams: Set<string> }>()
  for (const p of points) {
    if (!(p.clean_lap_count > 0) || !Number.isFinite(p.stddev_s) || !Number.isFinite(p.mean_s)) continue
    const a = acc.get(p.driver_id) ?? { spread: 0, mean: 0, races: 0, laps: 0, teams: new Set<string>() }
    a.spread += p.stddev_s * p.clean_lap_count
    a.mean += p.mean_s * p.clean_lap_count
    a.races += 1
    a.laps += p.clean_lap_count
    a.teams.add(p.constructor_id)
    acc.set(p.driver_id, a)
  }
  return [...acc.entries()]
    .map(([driver_id, a]) => ({ driver_id, spread_s: a.spread / a.laps, mean_s: a.mean / a.laps, races: a.races, laps: a.laps, teams: [...a.teams].sort() }))
    .sort((x, y) => x.spread_s - y.spread_s || x.driver_id.localeCompare(y.driver_id))
}

export function spreadLeader(rows: DriverSpread[]) {
  return pickLeader(rows, (r) => r.spread_s, { better: 'lower', tieWithin: TIE_S, eligible: (r) => r.races >= MIN_RACES })
}

export interface ConsistencyTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const CAVEAT = 'Estimated after allowing for the car, tyres, fuel, traffic and conditions. Steady is not the same as fast.'

export function consistencyTakeaway(rows: DriverSpread[], season: number, name: (code: string) => string): ConsistencyTakeaway {
  const out = spreadLeader(rows)
  switch (out.kind) {
    case 'empty':
      return { headline: `There are no consistency figures for ${season} yet.`, detail: 'Try another season.', thin: false }
    case 'thin':
      return {
        headline: `No driver has ${MIN_RACES} races in ${season} yet. ${name(out.best.driver_id)} looks steadiest so far.`,
        detail: `Treat this as a hint, not a ranking. ${CAVEAT}`,
        thin: true,
      }
    case 'tie':
      return {
        headline: `${joinNames(out.tied.map((r) => name(r.driver_id)))} were level as the most consistent in ${season}: lap times typically varied by about ${fmtSeconds(out.tied[0].spread_s)}.`,
        detail: CAVEAT,
        thin: false,
      }
    case 'single':
    case 'clear': {
      const lead = out.leader
      const next = out.kind === 'clear' ? ` Next steadiest: ${name(out.runnerUp.driver_id)}, about ${fmtSeconds(out.runnerUp.spread_s)}.` : ''
      return {
        headline: `${name(lead.driver_id)} was the most consistent in ${season}: their lap times typically varied by about ${fmtSeconds(lead.spread_s)}.`,
        detail: `Over ${plural(lead.races, 'race')}.${next} ${CAVEAT}`,
        thin: false,
      }
    }
  }
}
