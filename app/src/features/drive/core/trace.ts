// One recorded lap, a rival's or the player's own: where the car was at any time, and at what time it was anywhere.
import type { GhostFile, GhostPose } from './types'

export interface Trace {
  hz: number
  n: number
  /** Seconds, line to line. */
  timeS: number
  length: number
  s: Float64Array
  lat: Float32Array
  v: Float32Array
  throttle: Float32Array
  brake: Uint8Array
  gear: Uint8Array
  drs: Uint8Array
  /** The furthest point reached by each sample: s, unless the car rolled backwards. This is what time is looked up in. */
  far: Float64Array
}

/** The columns of a lap, as they come from a ghost file or from storage. */
export type LapColumns = Pick<GhostFile, 'hz' | 'timeS' | 's' | 'lat' | 'v' | 'throttle' | 'brake' | 'gear' | 'drs'>

export function makeTrace(g: LapColumns, length: number): Trace {
  const far = new Float64Array(g.s.length)
  let top = -Infinity
  for (let i = 0; i < far.length; i++) far[i] = top = Math.max(top, g.s[i])
  return {
    hz: g.hz, n: g.s.length, timeS: g.timeS, length, far,
    s: Float64Array.from(g.s), lat: Float32Array.from(g.lat), v: Float32Array.from(g.v), throttle: Float32Array.from(g.throttle),
    brake: Uint8Array.from(g.brake), gear: Uint8Array.from(g.gear), drs: Uint8Array.from(g.drs),
  }
}

export const newPose = (): GhostPose => ({ s: 0, lat: 0, v: 0, brake: false, drs: false })

/**
 * Pose t seconds after crossing the line. Past the end of the lap it carries on into the same lap again, so a rival who has
 * finished first keeps going. s stays in 0..length.
 */
export function poseAt(tr: Trace, t: number, out: GhostPose): GhostPose {
  const time = t <= 0 ? 0 : t < tr.timeS ? t : t % tr.timeS
  const u = Math.min(time * tr.hz, tr.n - 1)
  const i = Math.min(tr.n - 2, Math.floor(u))
  const f = u - i
  const j = i + 1
  // Smooth through the samples, so the car does not change speed in steps.
  const a = tr.s[i]
  const b = tr.s[j]
  const d = b - a
  const m0 = i > 0 ? (b - tr.s[i - 1]) / 2 : d
  const m1 = j < tr.n - 1 ? (tr.s[j + 1] - a) / 2 : d
  const s = a + f * (m0 + f * (3 * d - 2 * m0 - m1 + f * (m0 + m1 - 2 * d)))
  out.s = s < 0 ? s + tr.length : s >= tr.length ? s - tr.length : s
  out.lat = tr.lat[i] + (tr.lat[j] - tr.lat[i]) * f
  out.v = tr.v[i] + (tr.v[j] - tr.v[i]) * f
  out.brake = tr.brake[f < 0.5 ? i : j] === 1
  out.drs = tr.drs[f < 0.5 ? i : j] === 1
  return out
}

/** Sample index (with fraction) at which the car first got s metres into the lap. */
function indexAt(tr: Trace, s: number): number {
  let lo = 0
  let hi = tr.n - 1
  if (s <= tr.far[0]) return 0
  if (s >= tr.far[hi]) return hi
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (tr.far[mid] < s) lo = mid
    else hi = mid
  }
  return lo + (s - tr.far[lo]) / Math.max(1e-9, tr.far[hi] - tr.far[lo])
}

/** Seconds into the lap at which the car first got s metres along it. */
export const timeAt = (tr: Trace, s: number) => (s <= 0 ? 0 : s >= tr.length ? tr.timeS : Math.min(tr.timeS, indexAt(tr, s) / tr.hz))

export function speedAt(tr: Trace, s: number): number {
  const u = indexAt(tr, s)
  const i = Math.min(tr.n - 2, Math.floor(u))
  return tr.v[i] + (tr.v[i + 1] - tr.v[i]) * (u - i)
}
export const latAt = (tr: Trace, s: number) => {
  const u = indexAt(tr, s)
  const i = Math.min(tr.n - 2, Math.floor(u))
  return tr.lat[i] + (tr.lat[i + 1] - tr.lat[i]) * (u - i)
}
