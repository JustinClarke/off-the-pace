// The fixed step under a screen that refreshes at any rate. Pure: wall time goes in, whole steps come out.
import { mod, wrapAngle } from '../../replay/onboard/math'
import { STEP, type CarSim } from '../core/types'

/** After a stall the game carries on from where it was instead of racing to catch up. */
export const MAX_FRAME_S = 0.1

export interface Loop {
  /** Runs onStep for every whole step due. Returns 0..1: how far the screen is between the last two steps. */
  advance(dt: number, onStep: (last: boolean) => void): number
  /** Drop the part of a step that is owed. */
  clear(): void
}

export function createLoop(step = STEP): Loop {
  let owed = 0
  return {
    advance(dt, onStep) {
      owed += dt > 0 ? Math.min(dt, MAX_FRAME_S) : 0
      // A hair of slack, so 1/60 s is four steps every time and never three then five.
      const n = Math.floor(owed / step + 1e-6)
      for (let i = 0; i < n; i++) onStep(i === n - 1)
      owed = Math.max(0, owed - n * step)
      return Math.min(1, owed / step)
    },
    clear() { owed = 0 },
  }
}

export const newCar = (): CarSim => ({
  x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, v: 0, vLat: 0, yawRate: 0, ax: 0, ay: 0, steer: 0, spin: 0, gear: 1, rpm: 0,
  throttle: 0, brake: 0, drsOpen: 0, drsAllowed: false, s: 0, lat: 0, slipFront: 0, slipRear: 0, wheels: ['road', 'road', 'road', 'road'], hit: 0,
})

/** Between two physics states. `out` may be neither of them. Discrete things (gear, surfaces) come from the newer one. */
export function blendCar(a: Readonly<CarSim>, b: Readonly<CarSim>, k: number, length: number, out: CarSim): CarSim {
  const q = 1 - k
  out.x = a.x * q + b.x * k
  out.y = a.y * q + b.y * k
  out.z = a.z * q + b.z * k
  out.yaw = b.yaw - wrapAngle(b.yaw - a.yaw) * q
  out.pitch = a.pitch * q + b.pitch * k
  out.roll = a.roll * q + b.roll * k
  out.v = a.v * q + b.v * k
  out.vLat = a.vLat * q + b.vLat * k
  out.yawRate = a.yawRate * q + b.yawRate * k
  out.ax = a.ax * q + b.ax * k
  out.ay = a.ay * q + b.ay * k
  out.steer = a.steer * q + b.steer * k
  out.spin = a.spin * q + b.spin * k
  out.rpm = a.rpm * q + b.rpm * k
  out.throttle = a.throttle * q + b.throttle * k
  out.brake = a.brake * q + b.brake * k
  out.drsOpen = a.drsOpen * q + b.drsOpen * k
  out.lat = a.lat * q + b.lat * k
  out.slipFront = a.slipFront * q + b.slipFront * k
  out.slipRear = a.slipRear * q + b.slipRear * k
  const d = b.s - a.s
  out.s = Math.abs(d) < length / 2 ? a.s * q + b.s * k : mod(b.s - (d > 0 ? d - length : d + length) * q, length)
  out.gear = b.gear
  out.drsAllowed = b.drsAllowed
  out.hit = b.hit
  for (let i = 0; i < 4; i++) out.wheels[i] = b.wheels[i]
  return out
}
export const copyCar = (from: Readonly<CarSim>, to: CarSim) => blendCar(from, from, 1, Infinity, to)
