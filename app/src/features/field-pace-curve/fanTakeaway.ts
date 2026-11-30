// Fan headline for the Field Pace Curve: how the field's adjusted lap time changed from the first to the last
// green-flag lap. Times are corrected for fuel and tyre compound, so they are not stopwatch times. Laps under a
// safety car, virtual safety car or red flag, the laps just after a restart, and laps with too few usable times
// (no value) are not compared. Pure; see fanTakeaway.test.ts.
import { isNum } from '../../ui/fan'
import type { MaybeCIPoint } from '../../ui/charts'

export interface FanPaceRow {
  lap_number: number
  field_pace_smoothed_s: number | null
  is_neutralised_lap: boolean | null
  is_restart_adjacent_lap: boolean | null
  rainfall_flag: boolean | null
}

export interface PaceLap {
  lap: number
  s: number
}

/** Changes that round to 0.00s are "about the same". */
export const LEVEL_S = 0.005

export function greenLaps(rows: readonly FanPaceRow[]): PaceLap[] {
  return rows
    .filter((r) => isNum(r.field_pace_smoothed_s) && r.is_neutralised_lap !== true && r.is_restart_adjacent_lap !== true)
    .map((r) => ({ lap: r.lap_number, s: r.field_pace_smoothed_s as number }))
    .sort((a, b) => a.lap - b.lap)
}

/** 87.153 -> "1:27.15"; under a minute -> "59.80s". Rounds first, so 119.999 reads "2:00.00". */
export function fmtLapTime(s: number): string {
  const r = Math.round(s * 100) / 100
  const min = Math.floor(r / 60)
  const sec = (r - min * 60).toFixed(2)
  return min > 0 ? `${min}:${sec.padStart(5, '0')}` : `${sec}s`
}

/**
 * Chart points as seconds slower than the quickest lap drawn (so the axis starts at a meaningful zero). Every lap
 * number in the range gets a point; neutralised laps and laps with no value are gaps.
 */
export function paceChart(rows: readonly FanPaceRow[]): { points: MaybeCIPoint[]; quickest: PaceLap | null } {
  const shown = new Map(
    rows
      .filter((r) => isNum(r.field_pace_smoothed_s) && r.is_neutralised_lap !== true)
      .map((r) => [r.lap_number, r.field_pace_smoothed_s as number]),
  )
  if (!shown.size) return { points: [], quickest: null }
  const quickest = [...shown].reduce<PaceLap>((q, [lap, s]) => (s < q.s ? { lap, s } : q), { lap: 0, s: Infinity })
  const laps = rows.map((r) => r.lap_number)
  const first = Math.min(...laps)
  const points: MaybeCIPoint[] = Array.from({ length: Math.max(...laps) - first + 1 }, (_, i) => {
    const s = shown.get(first + i)
    return { x: first + i, y: s === undefined ? null : s - quickest.s, lo: null, hi: null }
  })
  return { points, quickest }
}

export interface FieldPaceTakeaway {
  headline: string
  detail: string
  thin: boolean
}

export function fieldPaceTakeaway(rows: readonly FanPaceRow[]): FieldPaceTakeaway {
  const green = greenLaps(rows)
  if (!green.length) {
    return { headline: 'There is no green-flag lap with a field pace for this race.', detail: 'Try another race.', thin: false }
  }
  if (green.length < 2) {
    return {
      headline: 'Only one green-flag lap can be measured, so there is no change to report.',
      detail: `Lap ${green[0].lap}: ${fmtLapTime(green[0].s)} adjusted lap time.`,
      thin: true,
    }
  }
  const first = green[0]
  const last = green[green.length - 1]
  // From the two lap times as shown (0.01s), so the headline equals what a reader gets from the tiles.
  const change = (Math.round(last.s * 100) - Math.round(first.s * 100)) / 100
  const rain = rows.some((r) => r.rainfall_flag === true) ? ' Rain was recorded in this race, so changing weather can be part of this.' : ''
  const detail = `Comparing lap ${first.lap} with lap ${last.lap}, with fuel weight and tyre type taken out of the lap times.${rain}`
  if (Math.abs(change) < LEVEL_S) {
    return { headline: 'The field was about as quick on the last green-flag lap as on the first.', detail, thin: false }
  }
  return {
    headline: `The field was about ${Math.abs(change).toFixed(2)}s a lap ${change < 0 ? 'faster' : 'slower'} on the last green-flag lap than on the first.`,
    detail,
    thin: false,
  }
}
