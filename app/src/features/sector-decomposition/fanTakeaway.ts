// Fan headline for the sector page: which of the three timed sectors cost one driver the most. The value is the
// page's average sector time against the field's typical (middle) time around the same laps, in seconds a lap:
// positive = slower (queries.ts, methodology.tsx). Pure; see fanTakeaway.test.ts.
import { fmtSeconds, joinNames, pickLeader, plural } from '../../ui/fan'
import type { SectorDecompositionResult, SectorDriverResult } from './transform'

export type SectorNo = 1 | 2 | 3
export const SECTORS: SectorNo[] = [1, 2, 3]

export interface DriverSector {
  sector: SectorNo
  row: SectorDriverResult
}

/** Gaps closer than this read the same at two decimals. */
export const TIE_S = 0.005

export const sectorRowsOf = (result: SectorDecompositionResult, sector: SectorNo): SectorDriverResult[] =>
  result[`s${sector}` as const]

export function driverSectors(result: SectorDecompositionResult, driver: string): DriverSector[] {
  return SECTORS.flatMap((sector) => {
    const row = sectorRowsOf(result, sector).find((r) => r.driver_id === driver)
    return row ? [{ sector, row }] : []
  })
}

/** Every driver in the race with at least one sector, in the page's order (sector 1 fastest first). */
export function sectorDrivers(result: SectorDecompositionResult): string[] {
  return [...new Set(SECTORS.flatMap((s) => sectorRowsOf(result, s).map((r) => r.driver_id)))]
}

/** An explicit pick in this race, else your driver, else the top row of the page's first sector. */
export function fanSectorDriver(picked: string, favourite: string | null, drivers: readonly string[]): string {
  if (drivers.includes(picked)) return picked
  if (favourite && drivers.includes(favourite)) return favourite
  return drivers[0] ?? ''
}

export const maxLaps = (result: SectorDecompositionResult): number =>
  Math.max(0, ...SECTORS.flatMap((s) => sectorRowsOf(result, s).map((r) => r.lap_count)))

/** Under half the laps of the best-covered driver: an average worth only a hint. */
export const fewLaps = (laps: number, raceMax: number): boolean => laps < raceMax / 2

export interface SectorTakeaway {
  headline: string
  detail: string
  thin: boolean
}

export function sectorTakeaway(sectors: DriverSector[], name: string, raceMax: number): SectorTakeaway {
  const out = pickLeader(sectors, (s) => s.row.avg_pace_delta_s, { better: 'higher', tieWithin: TIE_S })
  if (out.kind === 'empty') {
    return { headline: `There are not enough timed laps to compare ${name}'s sectors.`, detail: 'Try another driver or race.', thin: false }
  }
  const laps = Math.max(...sectors.map((s) => s.row.lap_count))
  const thin = fewLaps(laps, raceMax)
  const detail = [
    `Average over up to ${plural(laps, 'lap')}, against the field's typical time in each sector around the same laps.`,
    sectors.length < 3 ? `Only ${sectors.length} of the 3 sectors have enough timed laps.` : '',
    thin ? 'That is far fewer laps than others in this race, so treat it as a hint.' : '',
  ].filter(Boolean).join(' ')

  const top = out.kind === 'tie' ? out.tied[0] : out.kind === 'thin' ? out.best : out.leader
  const worst = top.row.avg_pace_delta_s

  if (worst > TIE_S) {
    if (out.kind === 'tie') {
      return {
        headline: `Sectors ${joinNames(out.tied.map((s) => String(s.sector)))} cost ${name} about equally: about ${fmtSeconds(worst)} a lap each.`,
        detail, thin,
      }
    }
    const only = sectors.length === 1
    return {
      headline: only
        ? `Sector ${top.sector}, the only one that can be compared, cost ${name} about ${fmtSeconds(worst)} a lap.`
        : `Sector ${top.sector} cost ${name} the most: about ${fmtSeconds(worst)} a lap slower than the typical pace.`,
      detail, thin,
    }
  }

  // No sector is slower than typical: name the strongest instead.
  const best = pickLeader(sectors, (s) => s.row.avg_pace_delta_s, { better: 'lower', tieWithin: TIE_S })
  const low = best.kind === 'tie' ? best.tied : best.kind === 'clear' || best.kind === 'single' ? [best.leader] : [top]
  const gain = low[0].row.avg_pace_delta_s
  if (gain >= -TIE_S) {
    return {
      headline: `${name} matched the typical pace ${sectors.length === 1 ? `in sector ${top.sector}` : 'in every sector compared'}.`,
      detail, thin,
    }
  }
  const which = low.length > 1 ? `sectors ${joinNames(low.map((s) => String(s.sector)))}` : `sector ${low[0].sector}`
  return {
    headline: `${name} lost no time in ${sectors.length === 1 ? 'the one sector compared' : 'any sector compared'}, and gained most in ${which}: about ${fmtSeconds(gain)} a lap.`,
    detail, thin,
  }
}
