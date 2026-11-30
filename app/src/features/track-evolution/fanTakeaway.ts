// Fan headline for Track Evolution: how far the fitted straight-line pace trend moved between the first and last
// measured lap of the race. The trend is an estimate, usually read as rubber build-up but not a measurement of it,
// and the model never lets it point slower (the slope is capped at zero). Pure; see fanTakeaway.test.ts.
import { isNum } from '../../ui/fan'
import type { MaybeCIPoint } from '../../ui/charts'

/** Changes that round to 0.00s are "no steady speed-up". */
export const FLAT_S = 0.005

export interface TrendPoint {
  lap: number
  /** Seconds against the race average; positive = slower. */
  v: number
}

/** First and last laps with a measured trend, and how many were measured. Null when none were. */
export function trendEnds(points: readonly MaybeCIPoint[]): { first: TrendPoint; last: TrendPoint; n: number } | null {
  const m = points
    .filter((p) => isNum(p.y))
    .map((p) => ({ lap: Number(p.x), v: p.y as number }))
    .sort((a, b) => a.lap - b.lap)
  return m.length ? { first: m[0], last: m[m.length - 1], n: m.length } : null
}

/** "0.55s slower", "0.55s faster", "level": where a lap sits against the race average. */
export function vsAverage(v: number): string {
  if (Math.abs(v) < FLAT_S) return 'level'
  return `${Math.abs(v).toFixed(2)}s ${v > 0 ? 'slower' : 'faster'}`
}

export interface TrackTakeaway {
  headline: string
  detail: string
  thin: boolean
}

export function trackTakeaway(points: readonly MaybeCIPoint[], hasRain: boolean): TrackTakeaway {
  const ends = trendEnds(points)
  if (!ends) {
    return { headline: 'The track trend could not be measured for this race.', detail: 'Try another race.', thin: false }
  }
  if (ends.n < 2) {
    return {
      headline: 'Too few laps could be measured to say whether the track got faster.',
      detail: `Only lap ${ends.first.lap} has a reading.`,
      thin: true,
    }
  }
  // From the two figures as shown (2 dp), so the headline equals what a reader gets from the tiles.
  const change = Number(ends.last.v.toFixed(2)) - Number(ends.first.v.toFixed(2))
  const span = `Measured from lap ${ends.first.lap} to lap ${ends.last.lap}.`
  const rain = hasRain ? ' Rain was recorded in this race, so changing weather can be part of this.' : ''
  if (Math.abs(change) < FLAT_S) {
    return {
      headline: 'The model finds no steady speed-up over this race.',
      detail: `${span} The model does not report a track getting slower, so this covers both an unchanged track and a slowing one.${rain}`,
      thin: false,
    }
  }
  const size = `${Math.abs(change).toFixed(2)}s`
  const meaning = ' This is the steady trend in lap times across the field, not a direct measurement of the track surface.'
  if (change > 0) {
    return { headline: `The steady trend ran about ${size} a lap slower by the end of the race.`, detail: `${span}${meaning}${rain}`, thin: false }
  }
  return {
    headline: hasRain
      ? `Rain fell in this race, so this is not a track-grip figure: lap times trended about ${size} a lap faster.`
      : `Lap times trended about ${size} a lap faster over the race, the model estimates.`,
    detail: `${span}${meaning}${rain}`,
    thin: false,
  }
}
