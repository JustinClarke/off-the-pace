// What the player did in a corner against the plan, from their own pedals and speed. States what happened, never why.
import type { CarSim, CoachCorner, CoachNow, CornerNote } from '../core/types'
import { LEAD } from './limits'
import type { Road } from './plan'

const ON = 0 // s where the brakes went on; -1 = not yet
const DUE = 1 // s where the coach asked for them; -1 = not yet
const EARLY = 2 // metres left to the braking point when they went on
const SLOW = 3 // slowest speed, m/s
const FULL = 4 // s where the throttle went down for good; -1 = not yet
const PRESS = 5 // seconds the brake has been down
const WIDE = 6
const CUT = 7
const SLID = 8
const DOWN = 9
const IN = 10 // speed at the braking point
const BEND = 11 // which way the last real bend went, + = left

export class Notes {
  private readonly st = new Float64Array(12)
  private at = -1
  private done = true
  private readonly note: CornerNote
  private ready = false

  constructor(private readonly road: Road) {
    this.note = { corner: road.plan.corners[0], kind: 'good', brakeM: null, apexKmh: 0, powerM: null }
  }

  reset() {
    this.at = -1
    this.done = true
    this.ready = false
  }

  take(): CornerNote | null {
    if (!this.ready) return null
    this.ready = false
    return this.note
  }

  update(car: Readonly<CarSim>, dt: number, now: Readonly<CoachNow>) {
    const { road, st } = this
    const { corners } = road.plan
    const c = now.corner
    if (!c) return
    if (c !== corners[this.at]) {
      if (!this.done && this.at >= 0) this.finish(corners[this.at], car)
      const fresh = this.at < 0
      this.at = corners.indexOf(c)
      st.fill(0)
      st[ON] = st[DUE] = st[FULL] = -1
      st[SLOW] = Infinity
      // Joined half way through: nothing fair to say about it.
      this.done = fresh && this.gap(car.s, c.brakeFrom ?? c.turnIn) > -20
      // Still on the brakes from the last corner: that is not this one's braking.
      if (car.brake > 0.1) st[PRESS] = -1
    }
    if (this.done) return
    const brake = car.brake > 0.1
    const past = this.gap(car.s, c.apex)
    if (c.brakeFrom != null && st[ON] < 0 && past < 0) {
      if (st[DUE] < 0 && now.phase === 'brake') {
        st[DUE] = car.s
        st[IN] = car.v
      }
      if (brake && st[PRESS] >= 0) {
        if (st[PRESS] === 0) {
          st[EARLY] = Number.isFinite(now.brakeInM) ? now.brakeInM : -this.gap(car.s, c.brakeFrom)
          st[DOWN] = car.s
          if (st[DUE] < 0) st[IN] = car.v
        }
        st[PRESS] += dt
        // A dab half a straight away was for something else.
        if (st[PRESS] > 0.1 && st[EARLY] < st[IN] * 2.5) st[ON] = st[DOWN]
      } else if (!brake) st[PRESS] = 0
    }
    if (this.gap(car.s, c.turnIn) > -30 && car.v < st[SLOW]) {
      st[SLOW] = car.v
      st[FULL] = -1
    }
    if (car.throttle > 0.9 && past > -10) {
      if (st[FULL] < 0) st[FULL] = car.s
    } else st[FULL] = -1
    const bend = road.k[Math.min(road.k.length - 1, Math.max(0, Math.floor(car.s / road.plan.step)))]
    if (Math.abs(bend) > 1 / 300) st[BEND] = bend
    let off = 0
    for (let w = 0; w < 4; w++) if (car.wheels[w] === 'verge') off++
    if (off >= 3 && st[BEND] !== 0) {
      if (car.lat > 0 === st[BEND] > 0) st[WIDE] = 1
      else st[CUT] = 1
    }
    if (car.slipRear > 1.25 && past > 0) st[SLID] = 1
    const out = this.gap(car.s, c.fullFrom)
    if (out > 30 && (st[FULL] >= 0 || out > 120)) this.finish(c, car)
  }

  private finish(c: CoachCorner, car: Readonly<CarSim>) {
    const { st, note } = this
    this.done = true
    if (st[SLOW] === Infinity || (st[CUT] > 0 && st[WIDE] === 0)) return
    const dv = st[SLOW] - c.speed
    let brakeM: number | null = null
    if (c.brakeFrom != null && st[ON] >= 0) {
      brakeM = st[DUE] >= 0 ? this.gap(st[ON], st[DUE]) - st[IN] * LEAD : -(st[EARLY] + st[IN] * LEAD)
    }
    const powerM = c.brakeFrom == null ? null : this.gap(st[FULL] >= 0 ? st[FULL] : car.s, c.fullFrom)
    // How far outside "close enough" each one is; 1 = just.
    const early = brakeM == null ? 0 : -brakeM / Math.max(15, st[IN] * 0.35)
    const late = brakeM == null ? 0 : brakeM / Math.max(12, st[IN] * 0.25)
    // Flat out all the way: the speed there is the last corner's doing.
    const flat = c.brakeFrom == null && c.fullFrom === c.apex
    const slow = flat ? 0 : -dv / Math.max(2, c.speed * 0.08)
    const lazy = powerM == null ? 0 : powerM / Math.max(25, c.speed * 0.7)
    const eager = powerM == null ? 0 : -powerM / Math.max(15, c.speed * 0.45)
    note.corner = c
    note.brakeM = brakeM
    note.apexKmh = dv * 3.6
    note.powerM = powerM
    note.kind = 'good'
    if (st[WIDE] > 0) note.kind = 'wide'
    else {
      let worst = 1
      if (slow > worst) { worst = slow; note.kind = 'slow-apex' }
      // Of two things that are both true, the one that came first: it is the one to change.
      if (early > 1) { worst = Math.max(worst, early); note.kind = 'early-brake' }
      if (lazy > worst) { worst = lazy; note.kind = 'late-power' }
      // Braking late or going early is only a mistake if it cost something.
      if (late > worst && (slow > 0.5 || lazy > 0.5)) { worst = late; note.kind = 'late-brake' }
      if (eager > worst && st[SLID] > 0) note.kind = 'early-power'
    }
    // A flat-out corner taken flat out needs no praise every lap.
    if (flat && note.kind === 'good') return
    this.ready = true
  }

  /** Metres from b to a along the road, the short way. */
  private gap(a: number, b: number): number {
    const L = this.road.plan.n * this.road.plan.step
    const d = a - b
    return d > L / 2 ? d - L : d < -L / 2 ? d + L : d
  }
}
