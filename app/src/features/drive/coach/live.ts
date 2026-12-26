// Advice for the car as it is now. Runs once a frame, allocates nothing: running numbers live in typed arrays.
import { clamp, wrapAngle } from '../../replay/onboard/math'
import type { TrackModel } from '../../replay/onboard/track'
import type { CarSim, Coach, CoachNow, CoachPhase, CoachPlan, CornerNote } from '../core/types'
import { LEAD } from './limits'
import { Notes } from './notes'
import { drive, throttleFor, type Road } from './plan'

/** Seconds of warning. Gone again only once braking is further off than the second figure. */
const READY_S = 1.3
const READY_OFF_S = 1.9
/** How hard to chase the wanted speed, per second. */
const GAIN = 4
/** Seconds in hand at which someone who braked too early should come off the brakes. */
const GO_S = 0.45
/** Metres looked ahead, and seconds: past that nothing is worth saying. */
const FAR_M = 1600
/** Shortest time a phase stays up, seconds. Braking never waits. */
const HOLD: Record<CoachPhase, number> = { flat: 0.35, ready: 0.25, brake: 0.25, ease: 0.25, turn: 0.25, power: 0.35 }

// Slots of `st`.
const T = 0 // seconds in this phase
const AX = 1 // smoothed acceleration
const B = 2 // advice, smoothed
const P = 3
const PEAK = 4 // hardest brake advice in this stop
const IN_M = 5 // from look(): metres and seconds to the brakes
const IN_S = 6
const LIFT_S = 7 // seconds to the first real lift
const WHERE = 8 // s where the brakes are needed
const WANT_B = 9
const WANT_P = 10
const OFF = 11 // seconds the throttle has been wanted mostly shut

export class Live implements Coach {
  readonly plan: CoachPlan
  readonly now: CoachNow = { phase: 'flat', corner: null, brakeInM: Infinity, brakeInS: Infinity, brake: 0, throttle: 1, target: 90, over: 0 }
  private readonly st = new Float64Array(16)
  private readonly notes: Notes
  /** Corner on show, as an index into the plan's; -1 = none yet. */
  private at = -1

  constructor(private readonly m: TrackModel, private readonly road: Road) {
    this.plan = road.plan
    this.notes = new Notes(road)
    this.reset()
  }

  reset() {
    this.st.fill(0)
    this.st[P] = 1
    this.at = -1
    const { now } = this
    now.phase = 'flat'
    now.corner = null
    now.brakeInM = now.brakeInS = Infinity
    now.brake = now.over = 0
    now.throttle = 1
    this.notes.reset()
  }

  takeNote(): CornerNote | null {
    return this.notes.take()
  }

  update(car: Readonly<CarSim>, dt: number): Readonly<CoachNow> {
    const { m, road, now, st, plan } = this
    if (!(dt > 0) || !Number.isFinite(car.v + car.s + car.lat)) return now
    const n = plan.n
    const i = Math.min(n - 1, Math.max(0, Math.floor(car.s / plan.step)))
    st[T] += dt
    st[AX] += (clamp(car.ax, -55, 20) - st[AX]) * (1 - Math.exp(-dt / 0.05))

    const facing = Math.cos(wrapAngle(car.yaw - m.yaw[i]))
    if (facing < 0.2 || car.v < -0.5) {
      // Turned round or rolling back: the road ahead is not ahead. Say nothing until it is.
      this.pick(i, false)
      this.to('turn')
      st[B] = st[PEAK] = 0
      st[P] = now.throttle = 0.3
      now.brake = now.over = 0
      now.brakeInM = now.brakeInS = Infinity
      now.target = road.dip[i]
      this.notes.reset()
      return now
    }

    let grass = 0
    for (let w = 0; w < 4; w++) if (car.wheels[w] === 'verge') grass++
    const v = Math.max(0, car.v)
    // On grass the car neither stops nor turns as it should: plan for less.
    const trust = grass >= 2 ? 0.85 : 1
    this.look(i, v, trust)
    this.pick(i, true)
    this.pedals(car, v, trust, dt)
    this.phase(i)

    const stopping = now.phase === 'brake' || now.phase === 'ease'
    now.brakeInM = stopping ? 0 : st[IN_M]
    now.brakeInS = stopping ? 0 : st[IN_S]
    now.brake = stopping ? st[B] : 0
    now.throttle = stopping ? 0 : (now.phase === 'flat' || now.phase === 'ready') && st[P] > 0.8 ? 1 : st[P]
    now.over = v - road.edge[i] * trust
    this.notes.update(car, dt, now)
    return now
  }

  /** Drives on from here, flat out where the plan allows, to where it would have to brake. */
  private look(i0: number, v0: number, trust: number) {
    const { st, road } = this
    const { lim, stop, rate, len, k, slope, car } = road
    const n = lim.length
    let i = i0
    let v = v0
    let d = 0
    let t = 0
    st[IN_M] = st[IN_S] = st[LIFT_S] = Infinity
    st[WHERE] = -1
    while (d < FAR_M) {
      const top = lim[i] * trust
      if (v >= top - 0.05) {
        // Over the plan already, or the plan slows from here faster than lifting does.
        if ((rate[i] < -3 && stop[i] > 0.12) || v > top + (road.lift[i] ? 2.5 : 1.5)) {
          st[IN_S] = Math.max(0, t - LEAD)
          st[IN_M] = Math.max(0, d - v0 * LEAD)
          st[WHERE] = i
          if (st[LIFT_S] === Infinity) st[LIFT_S] = st[IN_S]
          return
        }
        if (st[LIFT_S] === Infinity && rate[i] < -2) st[LIFT_S] = Math.max(0, t - LEAD)
        v = Math.min(v, top)
      }
      const a = drive(car, v, k[i], 1) - car.drag(v) - 9.81 * slope[i]
      const next = Math.sqrt(Math.max(4, v * v + 2 * a * len[i]))
      const dt = (2 * len[i]) / (v + next)
      t += dt
      d += len[i]
      v = next
      i = i + 1 === n ? 0 : i + 1
    }
  }

  /** Which corner to talk about: the one this stretch belongs to, or the next as soon as its braking is what matters. */
  private pick(i: number, ahead: boolean) {
    const { st, road, now, plan } = this
    const G = plan.corners.length
    if (!G) return
    const here = road.owner[i]
    // A corner already moved on to stays, until the car gets to its stretch.
    if (this.at !== here && (here + 1) % G !== this.at) this.at = here
    if (ahead && st[WHERE] >= 0 && this.at === here) {
      const j = st[WHERE]
      // The stop that starts here is for the slowest point after it.
      const own = this.stopOwner(j)
      if (own !== here && own === (here + 1) % G && st[IN_S] < 3 && this.past(i, here)) this.at = own
    }
    if (st[WHERE] >= 0 && this.stopOwner(st[WHERE]) !== this.at) st[IN_M] = st[IN_S] = Infinity
    now.corner = plan.corners[this.at]
    now.target = road.dip[i]
  }

  /** Whose braking zone is this? Follow the limit down to its lowest. */
  private stopOwner(j: number): number {
    const { lim, owner } = this.road
    const n = lim.length
    let i = j
    for (let q = 0; q < n; q++) {
      const b = i + 1 === n ? 0 : i + 1
      if (lim[b] > lim[i] + 0.02) break
      i = b
    }
    return owner[i]
  }

  /** Beyond the slowest point of corner g? */
  private past(i: number, g: number): boolean {
    const { plan } = this
    let d = i * plan.step - plan.corners[g].apex
    if (d < -plan.n * plan.step / 2) d += plan.n * plan.step
    else if (d > plan.n * plan.step / 2) d -= plan.n * plan.step
    return d > 0
  }

  /** What the feet should be doing by the time they can. */
  private pedals(car: Readonly<CarSim>, v: number, trust: number, dt: number) {
    const { st, road } = this
    const { lim, rate, k, slope } = road
    const n = lim.length
    const soon = Math.max(0, v + clamp(st[AX], -45, 12) * LEAD)
    let u = car.s / this.plan.step + ((v + soon) / 2) * LEAD / this.plan.step
    if (u >= n) u -= n
    const i = Math.min(n - 1, Math.floor(u))
    const j = i + 1 === n ? 0 : i + 1
    const f = u - i
    const top = (lim[i] + (lim[j] - lim[i]) * f) * trust
    const bend = Math.abs(k[i] + (k[j] - k[i]) * f)
    const hill = 9.81 * slope[i]
    const slowing = rate[i] + (rate[j] - rate[i]) * f
    const stopping = this.now.phase === 'brake' || this.now.phase === 'ease'
    let a: number
    if (slowing < -1 && soon < top) {
      // Ahead of the plan here. Before the brakes: stay on it. On them: shed what is left at the same rate as the plan sheds its own,
      // so the pedal keeps the plan's shape instead of chasing it. Well ahead of it: go again.
      const low = road.floor[i] * trust
      const left = clamp((soon * soon - low * low) / Math.max(40, top * top - low * low), 0, 1)
      if (stopping && st[IN_S] < GO_S) a = slowing * left
      else {
        a = 20
        // Off the brakes a little early, with the slowest point just ahead: roll down to it rather than squirt and brake again.
        if (this.now.phase === 'turn' && road.far[i] < soon) {
          const roll = (low * low - soon * soon) / 2 / Math.max(5, road.far[i])
          a = soon > low ? roll : GAIN * (low - soon)
        }
      }
    } else a = slowing + GAIN * (top - soon)
    const side = Math.min(1, (soon * soon * bend) / road.car.hold(soon))
    // Too fast in the bend itself: some of the grip has to go to slowing, even if that runs a little wide.
    const most = Math.min(1, (0.95 * road.car.hold(soon) * Math.sqrt(Math.max(0.35, 1 - side * side)) * trust) / road.car.pedal)
    const b = clamp((-a - road.car.lift(soon) - hill) / road.car.pedal, 0, most)
    // The car may be turning more than the line does here.
    const turning = Math.max(bend, soon > 8 ? (Math.abs(car.ay) * 0.9) / (soon * soon) : 0)
    let p = b > 0.02 ? 0 : throttleFor(road.car, soon, turning, a + hill)
    if (trust < 1) p *= 0.5
    st[WANT_B] = b
    st[WANT_P] = p
    st[OFF] = p < 0.6 ? st[OFF] + dt : 0
    st[B] += (b - st[B]) * (1 - Math.exp(-dt / 0.05))
    st[P] += (p - st[P]) * (1 - Math.exp(-dt / 0.09))
  }

  private phase(i: number) {
    const { now, st, road } = this
    const at = now.phase
    const held = st[T] >= HOLD[at]
    const b = st[B]
    const p = st[P]
    const due = st[IN_S] <= 0 || st[WANT_B] > 0.25
    if (at === 'brake' || at === 'ease') {
      st[PEAK] = Math.max(st[PEAK], b)
      if (!held) return
      // About to brake again: one long stop, not two.
      if (b < 0.03 && st[WANT_B] < 0.03 && st[IN_S] > 0.6) this.to(p > 0.9 ? 'flat' : p > 0.35 ? 'power' : 'turn')
      else if (at === 'brake' && b < st[PEAK] * 0.6) this.to('ease')
      else if (at === 'ease' && b > Math.max(0.35, st[PEAK] * 0.85)) this.to('brake')
      return
    }
    // Just off the brakes, or where a lift will do, a touch of brake is not worth a new signal; a real need is.
    const cornering = at === 'turn' || at === 'power'
    if (due && st[WANT_B] > (road.lift[i] ? 0.3 : !cornering ? 0.06 : !held ? 0.25 : 0.1)) {
      this.to('brake')
      st[PEAK] = 0
      return
    }
    if (!held) return
    const near = Math.min(st[IN_S], st[LIFT_S])
    if (at === 'ready') {
      // Brakes on the way: wait for them, not a moment of 'turn' first.
      if (st[OFF] > 0.25 && st[IN_S] > 0.3 && st[WANT_B] < 0.02) this.to('turn')
      else if (near > READY_OFF_S) this.to('flat')
    } else if (at === 'flat') {
      if (near < READY_S && near > 0.3) this.to('ready')
      else if (st[OFF] > 0.25 && st[IN_S] > 0.3) this.to('turn')
    } else if (at === 'turn') {
      if (p > 0.95 && near > 0.3) this.to('flat')
      else if (p > 0.4 && road.rate[i] > -1) this.to('power')
    } else if (st[IN_S] < READY_S && st[IN_S] > 0.35 && p > 0.5) this.to('ready') // Brakes soon: say so, even with the throttle still going in.
    else if (p > 0.96 && near > 0.3) this.to(near < READY_S ? 'ready' : 'flat')
    else if (p < 0.1 && st[OFF] > 0.25 && st[IN_S] > 0.3) this.to('turn')
  }

  private to(p: CoachPhase) {
    if (this.now.phase === p) return
    this.now.phase = p
    this.st[T] = 0
  }
}
