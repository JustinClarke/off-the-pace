// How every lap on a track begins, and how fast the car rolls when it is put back on the road. It comes from the track, never
// from the lap being chased, so a slow lap of your own cannot give you a slow start.
import { blurClosed, clamp, mod } from '../../replay/onboard/math'
import { loadGhost } from './loader'
import { makeTrace, speedAt } from './trace'
import type { GhostFile, LoadedTrack } from './types'

export interface Reference {
  /** Metres right of the centreline of the usual line, s metres into the lap. */
  lat(s: number): number
  /** m/s */
  v(s: number): number
}

const TOP = 88

/** Speeds worked out from the bends alone, for when the reference lap cannot be fetched. */
function speedsFromRoad({ model: m }: LoadedTrack): Float64Array {
  const { n, step } = m
  const span = Math.max(1, Math.round(15 / step))
  // Bend measured along the line cars take: the middle of the road is always a little tighter.
  const k = blurClosed(Float64Array.from({ length: n }, (_, i) => {
    const d = m.yaw[(i + span) % n] - m.yaw[mod(i - span, n)]
    return Math.atan2(Math.sin(d), Math.cos(d)) / (2 * span * step)
  }), step, 20)
  // Sideways grip grows with speed: v2 k = 17 + 0.005 v2.
  const v = Float64Array.from(k, (c) => { const a = Math.abs(c) - 0.005; return a > 17 / TOP ** 2 ? Math.sqrt(17 / a) : TOP })
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % n] ** 2 + 2 * 34 * step))
    for (let i = 0; i < n; i++) { const u = v[mod(i - 1, n)]; v[i] = Math.min(v[i], Math.sqrt(u * u + 2 * Math.max(0.2, Math.min(12, 780 / u) * (1 - (u / 92) ** 2)) * step)) }
  }
  return v
}

export function makeReference(t: LoadedTrack, lap: GhostFile | null): Reference {
  const L = t.model.length
  const line = t.file.racingLine
  const at = (a: ArrayLike<number>, s: number) => {
    const u = (mod(s, L) / L) * a.length
    const i = Math.floor(u) % a.length
    return a[i] + (a[(i + 1) % a.length] - a[i]) * (u - Math.floor(u))
  }
  const lat = (s: number) => (line?.length ? at(line, s) : 0)
  if (lap) {
    const tr = makeTrace(lap, L)
    return { lat, v: (s) => speedAt(tr, mod(s, L)) }
  }
  const v = speedsFromRoad(t)
  return { lat, v: (s) => clamp(at(v, s), 12, TOP) }
}

/** Never fails and never waits long: with no lap to go by, the road itself is enough. */
export async function loadReference(t: LoadedTrack, waitS = 5): Promise<Reference> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), waitS * 1000)
  try {
    return makeReference(t, await loadGhost(t.file.raceId, t.file.ghosts[0].driver, stop.signal))
  } catch (e) {
    console.warn('Starting speeds worked out from the road', e)
    return makeReference(t, null)
  } finally {
    clearTimeout(timer)
  }
}
