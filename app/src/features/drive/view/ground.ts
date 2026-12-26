// The drawn ground as numbers. The road mesh is flat across the road and falls away gently past its edges; everything that
// stands on it (car, ghost, camera, marks) asks here, so nothing floats and nothing sinks.
import { clamp } from '../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath, type PathPoint, type TrackModel } from '../../replay/onboard/track'

/** road.ts: the verge drops this much per metre. */
export const VERGE_FALL = 0.03

const p = newPathPoint()

/** Height of the drawn ground at s, lat. */
export function groundY(m: TrackModel, s: number, lat: number): number {
  samplePath(m, s, p)
  const past = lat < 0 ? -lat - sampleArray(m, m.halfL, s) : lat - sampleArray(m, m.halfR, s)
  return p.y - Math.max(0, past) * VERGE_FALL
}

export interface Spot { s: number; lat: number }

/** The point of the lap nearest x, z, looking only close to `near`, so a bridge is never confused with the road under it. */
export function locate(m: TrackModel, x: number, z: number, near: number, out: Spot): Spot {
  let s = near
  for (let q = 0; q < 4; q++) {
    samplePath(m, s, p)
    const sn = Math.sin(p.yaw)
    const cs = Math.cos(p.yaw)
    const dx = x - p.x
    const dz = z - p.z
    const lat = -dx * cs + dz * sn
    out.lat = lat
    // Off to the inside of a bend, a metre along the road is less than a metre of ground.
    const stretch = Math.max(0.25, 1 + p.k * lat)
    s += clamp((dx * sn + dz * cs) / stretch, -25, 25)
  }
  out.s = s
  return out
}

/** Nearest lat to `lat` that is at least `room` metres inside the walls. */
export function insideWalls(m: TrackModel, s: number, lat: number, room: number): number {
  const l = sampleArray(m, m.vergeL, s) - room
  const r = sampleArray(m, m.vergeR, s) - room
  return l + r <= 0 ? (r - l) / 2 : clamp(lat, -l, r)
}

export function worldAt(m: TrackModel, s: number, lat: number, out: PathPoint): PathPoint {
  samplePath(m, s, out)
  const past = lat < 0 ? -lat - sampleArray(m, m.halfL, s) : lat - sampleArray(m, m.halfR, s)
  out.x -= Math.cos(out.yaw) * lat
  out.z += Math.sin(out.yaw) * lat
  out.y -= Math.max(0, past) * VERGE_FALL
  return out
}
