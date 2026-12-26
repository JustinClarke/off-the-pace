// What the player's own car can do, as tables over speed. Taken from physics/spec.ts, so a change to the car changes the advice.
import { clamp } from '../../replay/onboard/math'
import type { CarSpec } from '../physics'

const G = 9.81
/** Table entries per m/s. */
const PER = 2
export const TOP = 110
/** Seconds between seeing and doing. All advice is for this far ahead, so the cue to brake comes this much before the brakes are needed. */
export const LEAD = 0.2

export interface Limits {
  /** Steady cornering the tyres can hold at v, m/s2: the weaker axle. */
  hold(v: number): number
  /** Most the rear tyres can push, going straight, m/s2. */
  push(v: number): number
  /** Full throttle at the wheels, m/s2, whatever the tyres say. */
  engine(v: number): number
  /** Air and rolling, m/s2; and the closed engine on top. */
  drag(v: number): number
  lift(v: number): number
  /** Full pedal, m/s2. */
  pedal: number
  /** The gear the automatic box is in after slowing to v. */
  gear(v: number): number
}

export function limitsOf(p: CarSpec): Limits {
  const N = TOP * PER + 2
  const hold = new Float64Array(N)
  const push = new Float64Array(N)
  const engine = new Float64Array(N)
  const drag = new Float64Array(N)
  const lift = new Float64Array(N)
  const gear = (v: number) => {
    let g = 1
    while (g < 8 && v * p.gears[g - 1] >= p.shiftDownTo) g++
    return g
  }
  const mu = (peak: number, wheel: number) => peak * (wheel / p.refLoad) ** -p.loadSense
  for (let i = 0; i < N; i++) {
    const v = i / PER
    const q = 0.5 * p.rho * v * v
    const load = p.mass * G + q * p.downArea
    hold[i] = (mu(Math.min(p.gripFront, p.gripRear), load / 4) * load) / p.mass
    // Pushing hard also leans the car on to its rear tyres: a few m/s2 worth.
    const rear = (p.mass * G * p.toFront) / (p.toFront + p.toRear) + q * p.downArea * (1 - p.downFront) + (p.mass * 6 * p.comHeight) / (p.toFront + p.toRear)
    push[i] = (mu(p.gripRear, rear / 2) * rear) / p.mass
    let g = 1
    while (g < 8 && v * p.gears[g - 1] > p.shiftUpAt) g++
    const x = clamp(Math.max(p.idle, v * p.gears[g - 1]) / 10500, 0, 1)
    const share = x * (2 - x) * 0.55 + x * 0.45
    engine[i] = (p.power * share) / Math.max(v, p.idle / p.gears[0]) / p.mass
    drag[i] = (q * p.dragArea + p.rolling * load) / p.mass
    lift[i] = drag[i] + (p.engineBrake * clamp((v * p.gears[gear(v) - 1]) / 10000, 0.3, 1.2)) / p.mass
  }
  const read = (a: Float64Array) => (v: number) => {
    const u = v <= 0 ? 0 : v >= TOP ? TOP * PER : v * PER
    const i = u | 0
    return a[i] + (a[i + 1] - a[i]) * (u - i)
  }
  return { hold: read(hold), push: read(push), engine: read(engine), drag: read(drag), lift: read(lift), pedal: p.brakeForce / p.mass, gear }
}
