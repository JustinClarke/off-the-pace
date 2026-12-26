// Where the player looks from. The replay's cameras follow the road; here the car is free, so they follow where it is going.
// Chase and far keep behind the direction of travel, not the nose: when the car slides, the player sees its flank.
import { clamp, damp, lerp, smoothstep, wrapAngle } from '../../replay/onboard/math'
import { newPose, type Pose } from '../../replay/onboard/camera'
import { newPathPoint, samplePath, type TrackModel } from '../../replay/onboard/track'
import type { CarSim, DriveCamera } from '../core/types'
import { groundY, insideWalls, locate, type Spot } from './ground'

/** The fastest the camera may turn round the car, rad/s. A hairpin needs about 1.3. */
const MAX_SWING = 2.8

const RIG = {
  chase: { back: 6.1, up: 1.95, look: 9, aimUp: 0.86, fov: 52, rush: 23 },
  far: { back: 9.4, up: 3.3, look: 11, aimUp: 0.75, fov: 50, rush: 19 },
}

export class DriveCam {
  readonly pose: Pose = newPose()
  /** True on the frame after a reset or teleport. */
  cutNow = true
  /** Direction the chase cameras face, before looking into the corner. */
  heading = 0
  private mode: DriveCamera
  private first = true
  private px = 0
  private py = 0
  private pz = 0
  private pYaw = 0
  private pSpeed = 0
  private into = 0
  private slope = 0
  private pull = 0
  private rise = 0
  private jolt = 0
  private sway = 0
  private punch = 0
  private rough = 0
  private clock = 0
  private back: number
  private up: number
  private look: number
  private aimUp: number
  private fov: number
  private rush: number
  private readonly spot: Spot = { s: 0, lat: 0 }
  private readonly road = newPathPoint()

  constructor(private readonly track: TrackModel, mode: DriveCamera) {
    this.mode = mode
    const r = RIG[mode === 'far' ? 'far' : 'chase']
    this.back = r.back
    this.up = r.up
    this.look = r.look
    this.aimUp = r.aimUp
    this.fov = r.fov
    this.rush = r.rush
  }

  setMode(m: DriveCamera) {
    this.mode = m
  }

  /** Next frame starts afresh. */
  cut() {
    this.first = true
  }

  /** ax, ay come straight from the car; everything that needs calming is calmed here. */
  update(car: Readonly<CarSim>, dt: number, calm: boolean): Pose {
    const speed = Math.hypot(car.v, car.vLat)
    const moved = Math.hypot(car.x - this.px, car.y - this.py, car.z - this.pz)
    const turned = Math.abs(wrapAngle(car.yaw - this.pYaw))
    // Further than it could have driven, or turned faster than any spin: the car was put somewhere.
    this.cutNow = this.first || moved > 2.5 + 1.6 * Math.max(speed, this.pSpeed) * dt || turned > 0.5 + 9 * dt
    this.first = false
    this.px = car.x
    this.py = car.y
    this.pz = car.z
    this.pYaw = car.yaw
    this.pSpeed = speed

    this.follow(car, speed, this.cutNow ? -1 : dt)
    this.shake(car, speed, dt, calm)
    if (this.mode === 'onboard') this.onboard(car, speed, dt, calm)
    else this.chase(car, speed, dt, calm)
    return this.pose
  }

  /** Turn towards the direction of travel. dt < 0 = cut straight to it. */
  private follow(car: Readonly<CarSim>, speed: number, dt: number) {
    const slip = Math.atan2(car.vLat, car.v)
    const travel = car.yaw - slip
    if (dt < 0) {
      this.heading = speed > 3 && Math.abs(slip) < 1.2 ? travel : car.yaw
      return
    }
    // A little of the nose, so the first touch of steering shows at once. None of it once the car is well sideways.
    const nose = 0.3 * (1 - smoothstep(0.35, 1, Math.abs(slip)))
    let d = wrapAngle(travel + slip * nose - this.heading)
    const drivingAway = car.v > 4 && Math.abs(slip) < 0.6
    // Reversing, or thrown back by a wall: travel has flipped but the view should not. Only pulling away the other way turns it.
    if (Math.abs(d) > 1.9 && !drivingAway) d = wrapAngle(d + Math.PI)
    const tau = lerp(0.3, 0.07, smoothstep(3, 24, speed))
    const step = d * (1 - Math.exp(-dt / tau)) * smoothstep(1, 5, speed)
    this.heading += clamp(step, -MAX_SWING * dt, MAX_SWING * dt)
  }

  private shake(car: Readonly<CarSim>, speed: number, dt: number, calm: boolean) {
    this.clock += dt
    let kerb = 0
    let verge = 0
    for (const w of car.wheels) {
      if (w === 'kerb') kerb++
      else if (w === 'verge') verge++
    }
    const want = Math.min(1.25, kerb * 0.38 + verge * 0.32) * smoothstep(4, 35, speed) + 0.24 * smoothstep(45, 90, speed) ** 2
    this.rough = calm || this.cutNow ? 0 : damp(this.rough, want, 0.06, dt)
    this.jolt = calm || this.cutNow ? 0 : Math.max(damp(this.jolt, 0, 0.12, dt), Math.min(1, car.hit / 18))
  }

  private wobble(a: number, b: number) {
    return Math.sin(this.clock * a) * 0.6 + Math.sin(this.clock * b + 1.7) * 0.4
  }

  private chase(car: Readonly<CarSim>, speed: number, dt: number, calm: boolean) {
    const { track, road, pose, spot } = this
    const rig = RIG[this.mode === 'far' ? 'far' : 'chase']
    const now = this.cutNow
    const ease = (cur: number, to: number, tau: number) => (now ? to : damp(cur, to, tau, dt))
    this.back = ease(this.back, rig.back, 0.13)
    this.up = ease(this.up, rig.up, 0.13)
    this.look = ease(this.look, rig.look, 0.13)
    this.aimUp = ease(this.aimUp, rig.aimUp, 0.13)
    this.fov = ease(this.fov, rig.fov, 0.13)
    this.rush = ease(this.rush, rig.rush, 0.13)

    // Look into the corner that is coming, as long as the car is going round the right way.
    samplePath(track, car.s, road)
    const along = Math.cos(road.yaw - this.heading)
    const facing = smoothstep(0.25, 0.75, along)
    samplePath(track, car.s + clamp(speed * 0.85, 14, 62), road)
    const into = clamp(wrapAngle(road.yaw - this.heading), -0.7, 0.7) * 0.3 * facing * smoothstep(3, 16, speed)
    this.into = ease(this.into, into, 0.22)

    // The hill as the camera sees it, along the way it faces.
    samplePath(track, car.s + 9 * along, road)
    this.slope = ease(this.slope, clamp(road.slope * along, -0.3, 0.3), 0.16)
    // Braking brings the car a touch nearer, power lets it stretch away.
    this.pull = ease(this.pull, calm ? 0 : clamp(car.ax * 0.018, -0.75, 0.32), 0.14)

    const sn = Math.sin(this.heading)
    const cs = Math.cos(this.heading)
    const back = this.back + this.pull
    let x = car.x - sn * back
    let z = car.z - cs * back
    locate(track, x, z, car.s - back * along, spot)
    const lat = insideWalls(track, spot.s, spot.lat, 0.55)
    if (lat !== spot.lat) {
      samplePath(track, spot.s, road)
      x += -Math.cos(road.yaw) * (lat - spot.lat)
      z += Math.sin(road.yaw) * (lat - spot.lat)
    }
    const floor = groundY(track, spot.s, lat)
    // Straight behind on the hill's own slope. Never below eye height over the ground that is really there.
    const y = Math.max(car.y - this.slope * back + this.up, floor + this.up * 0.72)
    const away = Math.hypot(car.x - x, car.z - z)
    // Pressed against a wall and close to the car: look down on it instead of through it.
    this.rise = ease(this.rise, 1.1 * smoothstep(back * 0.75, back * 0.4, away), 0.1)

    const tx = car.x + sn * this.look
    const tz = car.z + cs * this.look
    const r = this.rough + this.jolt * 2
    pose.x = x
    pose.y = y + this.rise + r * 0.018 * this.wobble(71, 113)
    pose.z = z
    pose.yaw = Math.atan2(tx - x, tz - z) + this.into + r * 0.0022 * this.wobble(59, 97)
    pose.pitch = Math.atan2(car.y + this.slope * this.look + this.aimUp - pose.y, Math.hypot(tx - x, tz - z)) + r * 0.0028 * this.wobble(83, 127)
    this.sway = ease(this.sway, calm ? 0 : clamp(-car.ay * 0.0009, -0.038, 0.038), 0.12)
    pose.roll = this.sway
    const rush = calm ? 0.35 : smoothstep(14, 88, speed)
    // Hard on the power the view opens, hard on the brakes it closes: speed is felt most as it changes.
    this.punch = ease(this.punch, calm ? 0 : clamp(car.ax * 0.09, -2.6, 1.6), 0.18)
    pose.fov = this.fov + this.rush * rush + this.punch
  }

  private onboard(car: Readonly<CarSim>, speed: number, dt: number, calm: boolean) {
    const { track, road, pose } = this
    const now = this.cutNow
    samplePath(track, car.s, road)
    const facing = smoothstep(0.3, 0.8, Math.cos(road.yaw - car.yaw))
    samplePath(track, car.s + clamp(speed * 0.6, 10, 38), road)
    // Eyes go to the corner, and a little to where a slide is carrying the car.
    const slip = speed > 4 && car.v > 0 ? clamp(Math.atan2(car.vLat, car.v), -0.6, 0.6) : 0
    const want = clamp(wrapAngle(road.yaw - car.yaw), -0.8, 0.8) * 0.26 * facing * smoothstep(3, 14, speed) - slip * 0.35
    this.into = now ? want : damp(this.into, want, 0.16, dt)
    this.pull = now || calm ? 0 : damp(this.pull, clamp(car.ax / 9.81, -5, 2), 0.09, dt)
    const r = this.rough + this.jolt * 2
    const back = 0.42
    const up = 1.22
    const sn = Math.sin(car.yaw)
    const cs = Math.cos(car.yaw)
    const lean = calm ? 0 : car.roll
    pose.x = car.x - sn * back + cs * lean * up
    pose.z = car.z - cs * back - sn * lean * up
    pose.y = car.y + up - Math.sin(car.pitch) * back + r * 0.007 * this.wobble(71, 113)
    pose.yaw = car.yaw + this.into + r * 0.0016 * this.wobble(59, 97)
    // The horizon ahead, more than the nose, so a crest does not hide the road.
    const rise = clamp(road.slope, -0.25, 0.25) * facing
    pose.pitch = lerp(car.pitch, rise, 0.4) - 0.075 + this.pull * 0.0048 + r * 0.0022 * this.wobble(83, 127)
    pose.roll = calm ? 0 : lean * 0.6 - clamp(car.ay, -45, 45) * 0.0008
    pose.fov = 60 + 19 * (calm ? 0.35 : smoothstep(14, 88, speed))
  }
}
