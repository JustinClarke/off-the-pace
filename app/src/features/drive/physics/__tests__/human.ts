// An ordinary player for tests: sees late, brakes early or late, has a shaky thumb or two arrow keys, and has to get going again
// after a mistake. Everything goes through the real input shaping, so a fault in either the car or the input shows up here.
import { createHash } from 'node:crypto'
import { clamp, mod, wrapAngle } from '../../../replay/onboard/math'
import { sampleArray, type TrackModel } from '../../../replay/onboard/track'
import { STEP, type CarPhysics } from '../../core/types'
import { curve, deadZone, lockFor, steerBy } from '../../input/steering'
import type { CarSpec } from '../spec'
import { idle, steadyGrip, type Plan } from './autopilot'

/** The input module's steering, holding its own state. */
export interface Hands {
  /** Thumb position and key (-1, 0, 1) in, Controls.steer out. */
  steer(stick: number, key: number, dt: number, speed: number): number
  /** Where the thumb has learned to go for this Controls.steer: the inverse of the shaping. */
  aim(want: number, speed: number): number
}

export interface Person {
  seed: number
  keys: boolean
  /** Seconds between something happening and the hands answering. */
  delay: number
  /** Spread of the braking point, seconds. */
  brakeErr: number
  /** Spread of the thumb, share of its travel. */
  shake: number
  /** Share of the steering needed that they give at first: under 1 = always a little too little. */
  turn?: number
  /** Never lifts, never brakes. */
  flat?: boolean
}
/** Somebody who knows the track a little. */
export const ORDINARY: Person = { seed: 1, keys: false, delay: 0.13, brakeErr: 0.12, shake: 0.05 }

export interface Outing {
  laps: number[]
  /** Times three or more wheels left the road, and seconds spent there. */
  offs: number
  offS: number
  spins: number
  hits: number
  /** Seconds below 3 m/s. */
  stuckS: number
  /** Longest time below 3 m/s in one go. */
  worstStuckS: number
  /** Seconds in which a tyre pair was well past its peak, front and rear. */
  frontS: number
  rearS: number
  /** Steering reversals a second above 0.05 of the lock. */
  saw: number
  /** RMS distance from the line, metres, while on the road. */
  wander: number
  why: string[]
  distance: number
}

export function drive(phys: CarPhysics, m: TrackModel, p: Plan, spec: CarSpec, hands: Hands, who: Person, laps: number, from = m.length - 300, limitS = 1e4): Outing {
  let seed = who.seed * 7919 + 13
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd())
  const { car } = phys
  const c = idle()
  const DT = 1 / 60
  const lag = Math.max(1, Math.round(who.delay / DT))
  const past = Array.from({ length: lag }, () => ({ x: 0, z: 0, yaw: 0, v: 0, r: 0, s: 0, beta: 0 }))
  phys.reset(from, sampleArray(m, p.lat, from), sampleArray(m, p.v, from) * 0.9)
  const note = (o: (typeof past)[0]) => {
    o.x = car.x; o.z = car.z; o.yaw = car.yaw; o.v = car.v; o.r = car.yawRate; o.s = car.s
    o.beta = Math.atan2(-car.vLat, Math.max(3, Math.abs(car.v)))
  }
  past.forEach(note)
  const out: Outing = { laps: [], offs: 0, offS: 0, spins: 0, hits: 0, stuckS: 0, worstStuckS: 0, frontS: 0, rearS: 0, saw: 0, wander: 0, why: [], distance: 0 }
  const L = m.length
  let thumb = 0
  let tremble = 0
  let err = 0
  let braking = false
  let key = 0
  let keyFor = 0
  let gas = false
  let stop = false
  /** Where the wheels were in the last few frames: the eye is a little behind the hand. */
  const seen = [0, 0, 0]
  let slow = 0
  let stuck = 0
  let backing = 0
  let lapAt = -1
  let last = car.s
  let wasOff = false
  let wasSpun = false
  let hitFor = 0
  let dir = 0
  let ext = 0
  let wSum = 0
  let wN = 0
  let time = 0
  const pointAt = (s: number) => Math.floor(mod(s / p.step, p.n)) % p.n
  for (let f = 0; time < limitS; f++) {
    const o = past[f % lag] // the oldest
    // Where they think the car is now: carried on as it was going.
    const w = o.yaw + o.beta
    const mid = w + (o.r * who.delay) / 2
    const x = o.x + Math.sin(mid) * o.v * who.delay
    const z = o.z + Math.cos(mid) * o.v * who.delay
    const way = w + o.r * who.delay
    const v = Math.max(3, o.v)
    const s = o.s + o.v * who.delay
    const far = clamp(v * 0.5, 9, 40)
    const j = pointAt(s + far)
    const dx = p.x[j] - x
    const dz = p.z[j] - z
    const alpha = wrapAngle(Math.atan2(dx, dz) - way)
    const here = pointAt(o.s)
    const lost = Math.abs(wrapAngle(o.yaw - p.yaw[here]))
    const k = (2 * Math.sin(clamp(alpha, -1.4, 1.4))) / Math.max(6, Math.hypot(dx, dz))
    const most = steadyGrip(spec, v) * 0.97
    const use = clamp((v * v * k) / most, -0.99, 0.99)
    const slip = (Math.tan(Math.asin(use) / spec.shape) / Math.tan(Math.PI / 2 / spec.shape)) * (spec.peakFront - spec.peakRear)
    // The nose is pointing where it should not: opposite lock, by instinct.
    const slide = Math.abs(o.beta) > 0.09 ? o.beta - Math.sign(o.beta) * 0.09 : 0
    let want = -(Math.atan(3.6 * k) + slip + slide) / spec.lock // + = right, share of full lock
    if (who.turn && slide === 0) want *= who.turn
    if (lost > 1.6) want = Math.sign(wrapAngle(o.yaw - p.yaw[here])) || 1

    // --- Pedals.
    const target = sampleArray(m, p.v, s + v * (0.05 - err))
    const next = sampleArray(m, p.v, s + v * (0.15 - err))
    const pull = (target - o.v) * 5 - (target - next) / 0.1
    let throttle = 0
    let brake = 0
    if (!who.flat) {
      if (pull < -6) {
        brake = clamp((-pull - 4) / 42, 0, 1)
        braking = true
      } else {
        throttle = clamp(0.35 + pull * 0.12, 0, 1)
        if (braking && throttle > 0.6) {
          braking = false
          err = clamp(gauss(), -2, 2) * who.brakeErr
        }
      }
    } else throttle = 1
    if (lost > 1.2) { throttle = Math.min(throttle || 0.5, o.v > 12 ? 0 : 0.6); brake = o.v > 12 ? 0.6 : 0 }
    // --- Stopped: back up, then go.
    slow = Math.abs(car.v) < 1.2 ? slow + DT : 0
    if (slow > 1.2 && backing <= 0) backing = 3
    if (backing > 0) {
      backing -= DT
      slow = 0
      throttle = 0
      brake = 1
      if (car.v < -0.3) want = Math.sign(wrapAngle(o.yaw - p.yaw[here])) * -1
      else want = 0
    }
    if (who.keys) {
      // A key is down or up. Hysteresis stands in for a finger that does not flutter.
      gas = gas ? throttle > 0.25 : throttle > 0.5
      stop = stop ? brake > 0.12 : brake > 0.35
      throttle = gas && !stop ? 1 : 0
      brake = stop ? 1 : 0
    }

    // --- Hands.
    const shown = seen[f % 3]
    if (who.keys) {
      keyFor += DT
      const gap = want - shown
      const wide = Math.max(0.035, Math.abs(shown) * 0.18)
      const next = Math.abs(gap) < wide || (gap > 0 ? want <= 0 : want >= 0) ? 0 : Math.sign(gap)
      if (next !== key && keyFor > 0.06 + rnd() * 0.04) { key = next; keyFor = 0 }
      c.steer = hands.steer(0, key, DT, car.v)
    } else {
      tremble += (-tremble * DT) / 0.25 + gauss() * who.shake * Math.sqrt((2 * DT) / 0.25)
      thumb += (hands.aim(want, car.v) + tremble - thumb) * (1 - Math.exp(-DT / 0.045))
      c.steer = hands.steer(clamp(thumb, -1, 1), 0, DT, car.v)
    }
    seen[f % 3] = c.steer
    c.throttle = throttle
    c.brake = brake
    c.drs = false

    note(o)
    if (dir >= 0 && c.steer < ext - 0.05) { if (dir) out.saw++; dir = -1; ext = c.steer }
    else if (dir <= 0 && c.steer > ext + 0.05) { if (dir) out.saw++; dir = 1; ext = c.steer }
    else if (dir > 0) ext = Math.max(ext, c.steer)
    else if (dir < 0) ext = Math.min(ext, c.steer)

    for (let q = 0; q < 4; q++) {
      phys.step(c)
      time += STEP
      const ds = car.s - last
      out.distance += Math.abs(ds) > L / 2 ? ds - Math.sign(ds) * L : ds
      if (ds < -L / 2) {
        if (lapAt >= 0) out.laps.push(time - lapAt)
        lapAt = time
      }
      last = car.s
      if (car.hit > 2 && hitFor <= 0) { out.hits++; hitFor = 1; out.why.push(`hit ${car.hit.toFixed(0)} m/s at ${car.s.toFixed(0)}`) }
      hitFor -= STEP
      if (car.slipFront > 1.15) out.frontS += STEP
      if (car.slipRear > 1.15) out.rearS += STEP
    }
    const off = car.wheels.filter((q) => q === 'verge').length >= 3
    if (off) out.offS += DT
    else { wSum += (car.lat - p.lat[pointAt(car.s)]) ** 2; wN++ }
    if (off && !wasOff) { out.offs++; out.why.push(`off at ${car.s.toFixed(0)}, ${(car.v * 3.6).toFixed(0)} km/h`) }
    wasOff = off
    const spun = Math.abs(wrapAngle(car.yaw - p.yaw[pointAt(car.s)])) > 1.5
    if (spun && !wasSpun) { out.spins++; out.why.push(`spin at ${car.s.toFixed(0)}`) }
    wasSpun = spun
    if (Math.abs(car.v) < 3) { out.stuckS += DT; stuck += DT; out.worstStuckS = Math.max(out.worstStuckS, stuck) } else stuck = 0
    if (out.laps.length >= laps) break
  }
  out.saw /= time
  out.wander = Math.sqrt(wSum / Math.max(1, wN))
  return out
}

/** The real shaping of input/steering.ts. */
export function hands(keys: boolean): Hands {
  let at = 0
  return {
    aim(want, v) {
      const y = Math.min(1, Math.abs(want) / lockFor(v))
      let a = 0
      let b = 1
      for (let i = 0; i < 20; i++) {
        const c = (a + b) / 2
        if (curve(c) < y) a = c
        else b = c
      }
      return Math.sign(want) * (a < 0.01 ? 0 : 0.08 + a * 0.88)
    },
    steer(x, key, dt, v) {
      at = steerBy(at, curve(deadZone(x, 0.08)), key, keys, dt, v, 1)
      return at * lockFor(v)
    },
  }
}

/** Every bit of where the car was, on road, kerb, grass and wall, with every pedal and gear used. */
export function fingerprint(p: CarPhysics, from = 300): string {
  const h = createHash('sha256')
  const c = idle()
  const out = new Float64Array(12)
  p.reset(from, 1, 60)
  for (let i = 0; i < 240 * 60; i++) {
    const t = i * STEP
    c.steer = Math.sin(t * 1.7) * 0.25 + Math.sin(t * 0.31) * 0.1
    c.throttle = Math.max(0, Math.sin(t * 0.9) + 0.6) % 1
    c.brake = Math.sin(t * 0.9) < -0.7 ? 0.9 : 0
    c.drs = t % 9 > 4
    p.step(c)
    const k = p.car
    out.set([k.x, k.y, k.z, k.yaw, k.v, k.vLat, k.yawRate, k.throttle, k.brake, k.slipFront, k.slipRear, k.drsOpen])
    h.update(new Uint8Array(out.buffer))
  }
  return h.digest('hex').slice(0, 16)
}
