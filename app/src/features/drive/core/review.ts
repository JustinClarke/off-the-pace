// Where a lap was won and lost against a rival, corner by corner, in plain words. Rival laps come from positions taken
// four times a second, so small differences in one place are left alone rather than explained.
import type { TrackData } from '../../replay/core/types'
import { timeAt, type Trace } from './trace'

/** Corners closer together than this are driven as one. */
const JOIN_M = 160
const JOIN_MAX = 3
/** A corner starts here, where the braking for it can begin. */
const APPROACH_M = 200
/** Under this in one place is too close to call. */
export const CLOSE_S = 0.05

export interface Zone { label: string; from: number; to: number; apexFrom: number; apexTo: number }
export interface ZoneResult {
  zone: Zone
  /** Seconds, + = the player lost time here. */
  lostS: number
  /** Why, as a sentence about "you"; null when the traces show no clear reason. */
  why: string | null
}

const cornerName = (c: TrackData['corners'][number]) => `${c.number}${c.letter}`

export function zonesOf(track: Pick<TrackData, 'corners' | 'lengthM'>): Zone[] {
  const L = track.lengthM
  const groups: TrackData['corners'][] = []
  for (const c of [...track.corners].sort((a, b) => a.s - b.s)) {
    const g = groups[groups.length - 1]
    if (g && g.length < JOIN_MAX && c.s - g[g.length - 1].s < JOIN_M) g.push(c)
    else groups.push([c])
  }
  if (!groups.length) return [0, 1, 2].map((i) => ({ label: `Part ${i + 1} of the lap`, from: (L * i) / 3, to: (L * (i + 1)) / 3, apexFrom: (L * i) / 3, apexTo: (L * (i + 1)) / 3 }))
  const zones: Zone[] = []
  let from = 0
  if (groups[0][0].s - APPROACH_M > 250) {
    from = groups[0][0].s - APPROACH_M
    zones.push({ label: `Run to Turn ${cornerName(groups[0][0])}`, from: 0, to: from, apexFrom: 0, apexTo: 0 })
  }
  groups.forEach((g, i) => {
    const next = groups[i + 1]?.[0].s
    const end = g[g.length - 1].s
    const to = next == null ? L : Math.max((end + next) / 2, next - APPROACH_M)
    const names = g.map(cornerName)
    const label = names.length === 1 ? `Turn ${names[0]}` : `Turns ${names[0]} ${names.length === 2 ? 'and' : 'to'} ${names[names.length - 1]}`
    zones.push({ label, from, to, apexFrom: g[0].s, apexTo: end })
    from = to
  })
  return zones
}

interface Shape { min: number; brakeAt: number | null; fullAt: number | null; mean: number }

function shapeOf(tr: Trace, z: Zone): Shape {
  let min = Infinity
  let minS = z.from
  let brakeAt: number | null = null
  let fullAt: number | null = null
  for (let i = 0; i < tr.n; i++) {
    const s = tr.s[i]
    if (s < z.from || s >= z.to) continue
    if (brakeAt == null && tr.brake[i]) brakeAt = s
    if (tr.v[i] < min) {
      min = tr.v[i]
      minS = s
      fullAt = null
    }
    if (fullAt == null && s > minS && tr.throttle[i] > 0.9) fullAt = s
  }
  return { min, brakeAt, fullAt, mean: (z.to - z.from) / Math.max(0.01, timeAt(tr, z.to) - timeAt(tr, z.from)) }
}

const metres = (m: number) => `about ${Math.round(Math.abs(m) / 5) * 5} m`

function reason(me: Shape, them: Shape, z: Zone, lost: boolean): string | null {
  const sign = lost ? 1 : -1
  const run = z.apexTo === 0
  if (!run) {
    const slow = (them.min - me.min) * 3.6 * sign
    if (slow >= 6) return `You were ${Math.round(slow)} km/h ${lost ? 'slower' : 'faster'} at the slowest point.`
    if (me.brakeAt != null && them.brakeAt != null) {
      const early = (them.brakeAt - me.brakeAt) * sign
      if (early >= 25) return `You braked ${metres(early)} ${lost ? 'earlier' : 'later'}.`
    }
    if (me.fullAt != null && them.fullAt != null) {
      const late = (me.fullAt - them.fullAt) * sign
      if (late >= 25) return `You were back to full throttle ${metres(late)} ${lost ? 'later' : 'earlier'}.`
    }
  }
  const pace = (them.mean - me.mean) * 3.6 * sign
  return pace >= 4 ? `You averaged ${Math.round(pace)} km/h ${lost ? 'less' : 'more'} here.` : null
}

/** Every zone, in track order. The losses add up to the difference between the two laps. */
export function reviewLap(me: Trace, rival: Trace, zones: Zone[]): ZoneResult[] {
  return zones.map((zone) => {
    const lostS = timeAt(me, zone.to) - timeAt(me, zone.from) - (timeAt(rival, zone.to) - timeAt(rival, zone.from))
    const why = Math.abs(lostS) < CLOSE_S ? null : reason(shapeOf(me, zone), shapeOf(rival, zone), zone, lostS > 0)
    return { zone, lostS, why }
  })
}

/** The place that cost most and the place that gained most, if either is clear. */
export function headlines(r: ZoneResult[]): { lost: ZoneResult | null; gained: ZoneResult | null } {
  let lost: ZoneResult | null = null
  let gained: ZoneResult | null = null
  for (const z of r) {
    if (z.lostS >= CLOSE_S && z.lostS > (lost?.lostS ?? 0)) lost = z
    if (z.lostS <= -CLOSE_S && z.lostS < (gained?.lostS ?? 0)) gained = z
  }
  return { lost, gained }
}
