// Fan headline, peaks and default lines for the ratings timeline. Pure; see fanTakeaway.test.ts.
//
// Sign: a season rating is the driver's gap to the teammate in seconds a lap; negative = ahead. A driver's "peak" is
// their most negative season, and the interval around it is the page's own 95% range.
import { fmtSeconds, pickLeader, rankBy } from '../../ui/fan'
import type { DriverSeries } from './transform'
import type { EraRatingRow } from './queries'

/**
 * rating_confidence is races / (races + 5). At 0.5 and above a season rests more on the driver's own races than on the
 * pull toward the season average, so only those seasons can lead.
 */
export const MIN_CONFIDENCE = 0.5
/** Peaks within this of the best are called level (seconds a lap). */
export const TIE_S = 0.01
/** Lines drawn by default in Fan view, before your driver and any extra pick. */
export const TOP_N = 5

export interface Peak {
  driver_id: string
  season: number
  rating_s: number
  lo: number
  hi: number
  confidence: number
  races: number
}

const eligible = (p: Peak) => p.confidence >= MIN_CONFIDENCE

/**
 * One peak per driver: the best season among those with enough races, or (for a driver with none) their best season
 * of any size, which then cannot lead. Best first.
 */
export function seriesPeaks(series: readonly DriverSeries[], rows: readonly EraRatingRow[]): Peak[] {
  const meta = new Map(rows.map((r) => [`${r.driver_id}:${r.season}`, r]))
  const peaks: Peak[] = []
  for (const s of series) {
    const seasons: Peak[] = s.points.map((p) => {
      const row = meta.get(`${s.driver_id}:${p.x}`)
      return {
        driver_id: s.driver_id,
        season: p.x as number,
        rating_s: p.y as number,
        lo: p.lo as number,
        hi: p.hi as number,
        confidence: row?.rating_confidence ?? 0,
        races: row?.n_races ?? 0,
      }
    })
    const solid = seasons.filter(eligible)
    const best = rankBy(solid.length ? solid : seasons, (p) => p.rating_s, 'lower')[0]
    if (best) peaks.push(best)
  }
  return rankBy(peaks, (p) => p.rating_s, 'lower')
}

/** The top peaks, plus your driver and one extra pick when they are in the data. No duplicates. */
export function fanSelection(peaks: readonly Peak[], favourite: string | null, extra: string): string[] {
  const ids = peaks.filter(eligible).slice(0, TOP_N).map((p) => p.driver_id)
  for (const id of [favourite, extra]) {
    if (id && !ids.includes(id) && peaks.some((p) => p.driver_id === id)) ids.push(id)
  }
  return ids
}

/** "0.54s ahead" / "0.10s behind" / "level". */
export function gapWords(rating_s: number): string {
  if (Number(Math.abs(rating_s).toFixed(2)) === 0) return 'level'
  return `${fmtSeconds(rating_s)} ${rating_s < 0 ? 'ahead' : 'behind'}`
}

export interface PeakTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const CAVEAT = 'A rating is an estimated margin over whoever shared the car, not a ranking of greatness.'

export function peakTakeaway(peaks: readonly Peak[], name: (code: string) => string): PeakTakeaway {
  const out = pickLeader(peaks, (p) => p.rating_s, { better: 'lower', tieWithin: TIE_S, eligible })
  const lead = (p: Peak) => `${name(p.driver_id)} (${p.season})`
  if (out.kind === 'empty') {
    return { headline: 'There are no season ratings to compare yet.', detail: '', thin: false }
  }
  if (out.kind === 'thin') {
    return {
      headline: `No season has enough races to name a peak. ${lead(out.best)} looks highest so far.`,
      detail: `Treat this as a hint. ${CAVEAT}`,
      thin: true,
    }
  }
  if (out.kind === 'tie') {
    const names = out.tied.map(lead)
    return {
      headline: `Too close to call: ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} share the highest peak.`,
      detail: `Each is about ${gapWords(out.tied[0].rating_s)} of their teammate per lap. ${CAVEAT}`,
      thin: false,
    }
  }
  const top = out.leader
  if (top.rating_s >= 0 || gapWords(top.rating_s) === 'level') {
    return { headline: 'No driver has a season clearly ahead of their teammate in this data.', detail: CAVEAT, thin: false }
  }
  if (out.kind === 'single') {
    return {
      headline: `${name(top.driver_id)} is the only driver with a full enough season: ${gapWords(top.rating_s)} of their teammate in ${top.season}.`,
      detail: `There is nobody to compare with. ${CAVEAT}`,
      thin: true,
    }
  }
  const next = out.runnerUp
  // The likely ranges overlap: the page's own uncertainty cannot separate the two peaks.
  if (top.hi >= next.lo) {
    return {
      headline: `Too close to call for the highest peak, though ${name(top.driver_id)} in ${top.season} comes out on top.`,
      detail: `About ${fmtSeconds(top.rating_s)} a lap ahead of their teammate, against ${fmtSeconds(next.rating_s)} for ${lead(next)}, and their likely ranges overlap. ${CAVEAT}`,
      thin: false,
    }
  }
  return {
    headline: `${name(top.driver_id)} peaked highest: about ${fmtSeconds(top.rating_s)} a lap ahead of their teammate in ${top.season}.`,
    detail: `The next best peak is ${gapWords(next.rating_s)}, by ${lead(next)}. ${CAVEAT}`,
    thin: false,
  }
}
