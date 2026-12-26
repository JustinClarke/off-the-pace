// Lap timing, stepped with the physics. Pure: a car's place on the track goes in, exact times come out.
//
// `prog` is how far round the car is since it last started a lap, unwrapped: driving back over the line makes it negative,
// so only a whole lap forwards can bring it to `length`. Nothing here looks at the wall clock.
import { STEP, type CarSim } from './types'
import type { Trace } from './trace'

export type TimedCar = Pick<CarSim, 's' | 'lat' | 'v' | 'throttle' | 'brake' | 'gear' | 'drsOpen' | 'wheels'>

/** off: all four wheels past the kerbs. cut: skipped part of the lap. recover: put back on the road. */
export type InvalidWhy = 'off' | 'cut' | 'recover'

/** Returned by step(), added together. */
export const STARTED = 1
export const FINISHED = 2
export const SECTOR = 4
export const INVALID = 8

export interface LapResult {
  timeS: number
  valid: boolean
  why: InvalidWhy | null
  /** null for a track with no sector marks. */
  sectors: [number, number, number] | null
  /** null when the lap was too long to record. */
  trace: Trace | null
}

export const REC_HZ = 20
const REC_MAX = REC_HZ * 600
/** No car covers this much road in one step. More than this is a jump from one part of the lap to another. */
const JUMP_M = 12

export class LapTimer {
  /** False on the way to the line. */
  running = false
  prog = 0
  valid = true
  why: InvalidWhy | null = null
  /** Sector times of this lap so far; `passed` says how many are filled. */
  readonly sectors: [number, number, number] = [0, 0, 0]
  passed = 0
  last: LapResult | null = null
  private ticks = 0
  private start = 0
  private prevS = 0
  private prevLat = 0
  private prevV = 0
  /** Until the timer has been told of the first step, there is no "before" to interpolate from. */
  private cut = false
  private readonly marks: [number, number, number] | null
  // The lap being driven, sampled at even times from the exact moment it began.
  private readonly rs = new Float64Array(REC_MAX)
  private readonly rlat = new Float32Array(REC_MAX)
  private readonly rv = new Float32Array(REC_MAX)
  private readonly rthr = new Float32Array(REC_MAX)
  private readonly rbrk = new Uint8Array(REC_MAX)
  private readonly rgear = new Uint8Array(REC_MAX)
  private readonly rdrs = new Uint8Array(REC_MAX)
  private rn = 0

  constructor(readonly length: number, sectorS: [number, number] | null) {
    this.marks = sectorS ? [sectorS[0], sectorS[1], length] : null
  }

  /** Simulation seconds since the timer was made. Counted in whole steps, so it never drifts. */
  get now() { return this.ticks * STEP }
  /** Seconds into this lap; 0 before the line. */
  get lapTime() { return this.running ? this.now - this.start : 0 }

  /** Back to a rolling start at s metres along the lap (normally shortly before the line). */
  reset(s: number) {
    this.running = false
    this.prog = s > this.length / 2 ? s - this.length : s
    this.clear()
    this.place(s)
  }

  /** The car was picked up and put down at s: the lap goes on but does not count. */
  moved(s: number) {
    this.prog += this.delta(s)
    this.place(s)
    if (this.running) this.spoil('recover')
  }

  step(car: TimedCar): number {
    this.ticks++
    const d = this.delta(car.s)
    const before = this.prog
    this.prog += d
    let ev = 0
    if (Math.abs(d) > JUMP_M) {
      this.cut = true
      if (this.running) ev |= this.spoil('cut')
    }
    if (this.running) {
      // Sectors, then the line. Each mark is timed to the instant within the step, and counts once.
      while (this.marks && this.passed < 2 && this.prog >= this.marks[this.passed]) {
        this.sectors[this.passed] = this.crossing(before, d, this.marks[this.passed]) - this.start - this.doneBefore()
        this.passed++
        ev |= SECTOR
      }
      this.record(car, before)
      if (this.prog >= this.length) {
        const at = this.crossing(before, d, this.length)
        this.finish(at)
        this.begin(at, this.prog - this.length)
        this.record(car, before - this.length)
        ev |= FINISHED | STARTED
      } else if (this.cut && before < 0 && this.prog >= 0) {
        // After a jump the lap cannot be finished, so the line simply starts a new one.
        this.begin(this.crossing(before, d, 0), this.prog)
        this.record(car, before)
        ev |= STARTED
      }
      if (this.valid && car.wheels[0] === 'verge' && car.wheels[1] === 'verge' && car.wheels[2] === 'verge' && car.wheels[3] === 'verge') ev |= this.spoil('off')
    } else if (before < 0 && this.prog >= 0) {
      this.begin(this.crossing(before, d, 0), this.prog)
      this.record(car, before)
      ev |= STARTED
    }
    this.prevS = car.s
    this.prevLat = car.lat
    this.prevV = car.v
    return ev
  }

  private delta(s: number) {
    const L = this.length
    let d = s - this.prevS
    if (d > L / 2) d -= L
    else if (d < -L / 2) d += L
    return d
  }

  private place(s: number) {
    this.prevS = s
  }

  /** Simulation time at which `mark` was passed, during the step that has just ended. */
  private crossing(before: number, d: number, mark: number) {
    const f = d > 0 ? Math.min(1, Math.max(0, (mark - before) / d)) : 1
    return (this.ticks - 1 + f) * STEP
  }

  private doneBefore() {
    let t = 0
    for (let i = 0; i < this.passed; i++) t += this.sectors[i]
    return t
  }

  private clear() {
    this.valid = true
    this.why = null
    this.cut = false
    this.passed = 0
    this.rn = 0
  }

  private begin(at: number, prog: number) {
    this.clear()
    this.running = true
    this.start = at
    this.prog = prog
  }

  private spoil(why: InvalidWhy): number {
    if (!this.valid) return 0
    this.valid = false
    this.why = why
    return INVALID
  }

  private record(car: TimedCar, before: number) {
    const t1 = this.now - this.start
    const t0 = t1 - STEP
    while (this.rn < REC_MAX && this.rn / REC_HZ <= t1) {
      const i = this.rn
      const f = Math.min(1, Math.max(0, (i / REC_HZ - t0) / STEP))
      this.rs[i] = before + (this.prog - before) * f
      this.rlat[i] = this.prevLat + (car.lat - this.prevLat) * f
      this.rv[i] = this.prevV + (car.v - this.prevV) * f
      this.rthr[i] = car.throttle
      this.rbrk[i] = car.brake > 0.05 ? 1 : 0
      this.rgear[i] = car.gear
      this.rdrs[i] = car.drsOpen > 0.5 ? 1 : 0
      this.rn++
    }
  }

  private finish(at: number) {
    const timeS = at - this.start
    let sectors: LapResult['sectors'] = null
    if (this.marks && this.passed === 2) {
      this.sectors[2] = timeS - this.sectors[0] - this.sectors[1]
      sectors = [this.sectors[0], this.sectors[1], this.sectors[2]]
    }
    this.last = { timeS, valid: this.valid, why: this.why, sectors, trace: this.rn < REC_MAX ? this.trace(timeS) : null }
  }

  private trace(timeS: number): Trace {
    // One sample at or past the line, like a rival's file. The step that crossed the line may have ended before it.
    let n = this.rn
    if ((n - 1) / REC_HZ < timeS) {
      const p = n - 1
      const left = Math.max(1e-6, timeS - p / REC_HZ)
      this.rs[n] = this.rs[p] + (this.length - this.rs[p]) / (left * REC_HZ)
      this.rlat[n] = this.rlat[p]
      this.rv[n] = this.rv[p]
      this.rthr[n] = this.rthr[p]
      this.rbrk[n] = this.rbrk[p]
      this.rgear[n] = this.rgear[p]
      this.rdrs[n] = this.rdrs[p]
      n++
    }
    const s = this.rs.slice(0, n)
    s[0] = 0
    const far = s.slice()
    for (let i = 1; i < n; i++) if (far[i] < far[i - 1]) far[i] = far[i - 1]
    return {
      hz: REC_HZ, n, timeS, length: this.length, s, far,
      lat: this.rlat.slice(0, n), v: this.rv.slice(0, n), throttle: this.rthr.slice(0, n),
      brake: this.rbrk.slice(0, n), gear: this.rgear.slice(0, n), drs: this.rdrs.slice(0, n),
    }
  }
}
