// Where to look from. Every view is a pure function of the car's motion, so playing, scrubbing and seeking agree; the only
// thing that takes time is the short move between two views or two drivers.
import { clamp, easeInOut, lerp, smoothstep, wrapAngle } from './math'
import { place, type CarState } from './motion'
import { calmYawAt, newPathPoint, samplePath, type TrackModel } from './track'

export type RigView = 'onboard' | 'chase' | 'heli'

export interface Pose {
  x: number
  y: number
  z: number
  /** World heading, same convention as the track: +yaw = left. */
  yaw: number
  pitch: number
  /** + = leaning left. */
  roll: number
  fov: number
}
export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 60 })

export const MOVE_MS = 620
/** Past this, a glide would just be a blur across the infield. */
const CUT_M = 220
const G = 9.81

const p1 = newPathPoint()
const p2 = newPathPoint()

/**
 * @param fast 0 at normal speed, 1 at 20x and above: pulls back, looks further ahead and stops the body movement.
 */
export function rigPose(track: TrackModel, c: CarState, view: RigView, fast: number, calm: boolean, out: Pose): Pose {
  const body = calm ? 0 : 1 - fast
  const kmh = c.v * 3.6
  const rush = smoothstep(60, 330, kmh) * (calm ? 0 : 1 - fast * 0.6)
  const gx = clamp(c.a / G, -5, 2)
  const gy = clamp(c.aLat / G, -5, 5)

  if (view === 'heli') {
    const h = calmYawAt(track, c.dist)
    // The calm heading and the pit lane's differ, but the lane runs beside the track: close enough from up here.
    const back = lerp(44, 74, fast)
    const up = lerp(33, 74, fast)
    const ahead = lerp(30, 46, fast)
    out.x = c.x - Math.sin(h) * back - Math.cos(h) * 9
    out.z = c.z - Math.cos(h) * back + Math.sin(h) * 9
    out.y = c.y + up
    aim(out, c.x + Math.sin(h) * ahead, c.y, c.z + Math.cos(h) * ahead)
    out.roll = 0
    out.fov = 42
    return out
  }

  if (view === 'chase') {
    // Follow the same path the car took, so the camera swings through corners like a car behind it, never through a wall.
    const back = lerp(7.1, 17, fast) + body * clamp(gx * 0.22, -0.7, 0.3)
    const up = lerp(2.15, 8, fast)
    place(track, c.dist - back, c.lat * 0.75, c.pit, c.box, p1)
    // Lift off the ground plane of the car as well as the road under the camera, so a crest cannot hide the car.
    out.x = p1.x
    out.z = p1.z
    out.y = Math.max(p1.y, lerp(p1.y, c.y, 0.45)) + up
    const see = lerp(5, 26, fast)
    place(track, c.dist + see, c.lat * 0.8, c.pit, c.box, p2)
    aim(out, lerp(c.x, p2.x, 0.62), lerp(c.y, p2.y, 0.5) + 0.95, lerp(c.z, p2.z, 0.62))
    out.roll = body * gy * 0.007
    out.fov = lerp(50, 63, rush)
    return out
  }

  // Onboard: just above and behind the driver's head.
  const back = lerp(0.34, 3.4, fast) + body * gx * 0.012
  const up = lerp(1.13, 2.5, fast)
  // Drivers look into the corner: turn part of the way towards the road ahead.
  const reach = lerp(clamp(c.v * 0.55, 9, 34), 55, fast)
  samplePath(track, c.dist + reach, p1)
  const into = clamp(wrapAngle(p1.yaw - c.yaw) * (1 - c.pit), -0.9, 0.9) * lerp(0.3, 0.55, fast)
  const rise = clamp(p1.slope, -0.25, 0.25)
  out.yaw = c.yaw + into
  // Sat in the car at normal speed; swinging round behind it, so it stays in frame, when the race is being skimmed.
  const seat = c.yaw + into * fast
  out.x = c.x - Math.sin(seat) * back
  out.z = c.z - Math.cos(seat) * back
  out.y = c.y + up - c.slope * back
  out.pitch = lerp(c.slope, rise, 0.35) - lerp(0.078, 0.24, fast) + body * gx * 0.0045
  out.roll = body * gy * 0.013
  out.fov = lerp(56, 71, rush)
  return out
}

function aim(out: Pose, tx: number, ty: number, tz: number) {
  const dx = tx - out.x
  const dz = tz - out.z
  out.yaw = Math.atan2(dx, dz)
  out.pitch = Math.atan2(ty - out.y, Math.hypot(dx, dz))
}

/** Glides from wherever the camera is to the new view, or cuts when that is far away. */
export class CameraDirector {
  readonly pose = newPose()
  private readonly from = newPose()
  private readonly offset = newPose()
  private k = 1
  private has = false

  /** Start a move. `target` = where the new view would be this instant, `car` = the car it follows. */
  move(target: Pose, car: CarState, calm: boolean) {
    const p = this.pose
    const far = Math.hypot(target.x - p.x, target.y - p.y, target.z - p.z) > CUT_M
    if (!this.has || calm || far) {
      this.cut()
      return
    }
    Object.assign(this.from, p)
    // Kept relative to the car, so the glide travels with it instead of being left behind at 300 km/h.
    this.offset.x = p.x - car.x
    this.offset.y = p.y - car.y
    this.offset.z = p.z - car.z
    this.k = 0
  }

  cut() {
    this.k = 1
  }

  get moving() {
    return this.k < 1
  }

  update(target: Pose, car: CarState, realDt: number): Pose {
    const o = this.pose
    this.has = true
    if (this.k < 1) this.k = Math.min(1, this.k + (realDt * 1000) / MOVE_MS)
    if (this.k >= 1) return Object.assign(o, target)
    const e = easeInOut(this.k)
    const f = this.from
    o.x = car.x + lerp(this.offset.x, target.x - car.x, e)
    o.y = car.y + lerp(this.offset.y, target.y - car.y, e)
    o.z = car.z + lerp(this.offset.z, target.z - car.z, e)
    o.yaw = f.yaw + wrapAngle(target.yaw - f.yaw) * e
    o.pitch = lerp(f.pitch, target.pitch, e)
    o.roll = lerp(f.roll, target.roll, e)
    o.fov = lerp(f.fov, target.fov, e)
    return o
  }
}
