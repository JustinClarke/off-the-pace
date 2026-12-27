// One corner, again and again: where each attempt starts and ends, its clock, and the best attempt so far. Nothing in here
// knows about laps, and nothing in here can change one.
import { mod } from '../../replay/onboard/math'
import { FINISHED, INVALID, REC_HZ, type InvalidWhy, type TimedCar } from './lap'
import { zonesOf } from './review'
import { loadAttempt, saveAttempt } from './store'
import type { Trace } from './trace'
import { outside, STEP, type Assists, type CoachCorner, type CoachPlan, type LoadedTrack } from './types'

/** Before the first braking point: about three seconds to settle. */
const LEAD_M = 250
const LEAD_LEAST = 200
/** As far back as this to get out of the corner before: a car put down in the middle of a bend slides off it. */
const LEAD_MOST = 450
/** Sideways m/s2 a car can be put down in without a fuss. */
const CALM = 5
/** After full throttle: far enough for a poor exit to cost time. */
const EXIT_M = 150
/** But no further than the next braking point, or the quickest attempts would be those that never brake for it. */
const EXIT_LEAST = 50
/** A stretch stops short of the place it started from. */
const SPARE_M = 20

export interface PracticeCorner {
  /** Turn numbers, "5" or "8-10". Part of the storage key. */
  id: string
  /** As in the lap review: "Turn 5", "Turns 8 to 10". */
  label: string
  /** s where every attempt starts. */
  start: number
  /** Metres from there to the finish. It may run over the start line. */
  length: number
  /** s where the car is in the corner, for telling which was driven last. */
  turnIn: number
  /** The state every attempt starts in: the coach's line and speed. */
  lat: number
  v: number
}

/** In track order. The review's corners, without the run to the first of them. */
export function practiceCorners({ file, model }: LoadedTrack, plan: CoachPlan): PracticeCorner[] {
  const L = model.length
  const turns = file.track.corners
  const at = (a: Float32Array, s: number) => {
    const u = mod(s / plan.step, plan.n)
    const i = Math.min(plan.n - 1, Math.floor(u))
    return a[i] + (a[(i + 1) % plan.n] - a[i]) * (u - i)
  }
  // Sideways push on the coach's line at s: what the road bends, and how the line itself bends across it.
  const push = (s: number) => {
    const h = 12
    const line = (at(plan.lat, s + h) - 2 * at(plan.lat, s) + at(plan.lat, s - h)) / (h * h)
    return at(plan.v, s) ** 2 * Math.abs(at(model.k, s) - line)
  }
  /** The place nearest to 250 m before the brakes where the car runs straight; if there is none, the straightest. */
  const leadOf = (from: number) => {
    const load = (d: number) => Math.max(push(from - d), push(from - d + 10), push(from - d + 20))
    let best = LEAD_M
    for (let q = 0; q <= LEAD_MOST - LEAD_M; q += 5) for (const d of q ? [LEAD_M + q, LEAD_M - q] : [LEAD_M]) {
      if (d < LEAD_LEAST) continue
      if (load(d) < CALM) return d
      if (load(d) < load(best)) best = d
    }
    return best
  }
  const make = (label: string, first: CoachCorner, last: CoachCorner, end = last.apex): PracticeCorner => {
    const names = label.split(' ')
    const a = names[1]
    const b = names[names.length - 1]
    const from = first.brakeFrom ?? first.turnIn
    const lead = leadOf(from)
    const start = mod(from - lead, L)
    const next = plan.corners[(plan.corners.indexOf(last) + 1) % plan.corners.length].brakeFrom
    const exit = next == null ? EXIT_M : Math.min(EXIT_M, Math.max(EXIT_LEAST, mod(next - last.fullFrom, L)))
    // The last of joined corners can be flat, and further on than where the throttle went down.
    const turn = mod(end - from, L)
    const run = Math.max(mod(last.fullFrom - from, L) + exit, turn < L / 2 ? turn + EXIT_LEAST : 0)
    const length = Math.min(L - SPARE_M, lead + run)
    return { id: a === b ? a : `${a}-${b}`, label, start, length, turnIn: first.turnIn, lat: at(plan.lat, start), v: at(plan.v, start) }
  }
  // Without corner names the review has only thirds of a lap: the coach's own list is better.
  if (!turns.length) return plan.corners.map((c) => make(c.label, c, c))
  // The coach tells some of the review's corners as two. Both name them by their turns, and only that is sure to match.
  const placeOf = (c: CoachCorner) => turns.find((t) => `${t.number}${t.letter}` === c.label.split(' ')[1])?.s ?? c.apex
  return zonesOf(file.track).flatMap((z) => {
    if (z.apexTo === 0) return []
    const own = plan.corners.filter((c) => { const s = placeOf(c); return s >= z.apexFrom && s <= z.apexTo })
    return own.length ? [make(z.label, own[0], own[own.length - 1], z.apexTo)] : []
  })
}

/** The corner a car at s is in, or has most recently left. */
export function lastCorner(corners: readonly PracticeCorner[], s: number, length: number): PracticeCorner | null {
  let last: PracticeCorner | null = null
  for (const c of corners) if (!last || mod(s - c.turnIn, length) < mod(s - last.turnIn, length)) last = c
  return last
}

export interface AttemptTime {
  timeS: number
  valid: boolean
  why: InvalidWhy | null
  /** s is metres from the start of the stretch. null when it took too long to record. */
  trace: Trace | null
}

const REC_MAX = REC_HZ * 180
/** As for a lap: more than this in one step is a jump, not driving. */
const JUMP_M = 12

/** Runs from the moment the car is put down, by distance driven, so it does not matter where the start line is. */
export class AttemptTimer {
  running = false
  /** Metres from the start of the stretch; below 0 when the car has rolled back past it. */
  prog = 0
  valid = true
  why: InvalidWhy | null = null
  last: AttemptTime | null = null
  private goal = Infinity
  private ticks = 0
  private prevS = 0
  private prevLat = 0
  private prevV = 0
  private readonly rs = new Float64Array(REC_MAX + 1)
  private readonly rlat = new Float32Array(REC_MAX + 1)
  private readonly rv = new Float32Array(REC_MAX + 1)
  private readonly rthr = new Float32Array(REC_MAX + 1)
  private readonly rbrk = new Uint8Array(REC_MAX + 1)
  private readonly rgear = new Uint8Array(REC_MAX + 1)
  private readonly rdrs = new Uint8Array(REC_MAX + 1)
  private rn = 0

  /** `lapLength` is the whole track's: s starts again there. */
  constructor(readonly lapLength: number) {}

  get time() { return this.ticks * STEP }

  /** The car stands at the start of a stretch this long: go. */
  start(car: TimedCar, length: number) {
    this.running = this.valid = true
    this.why = this.last = null
    this.goal = length
    this.ticks = this.rn = this.prog = 0
    this.keep(car)
    this.record(car, 0)
  }
  stop() { this.running = false }

  /** The car was picked up and put down: the attempt goes on but does not count. */
  moved(car: TimedCar): number {
    this.prog += this.delta(car.s)
    this.keep(car)
    return this.running ? this.spoil('recover') : 0
  }

  /** Returns INVALID and FINISHED, added together. */
  step(car: TimedCar): number {
    if (!this.running) return 0
    this.ticks++
    const d = this.delta(car.s)
    const before = this.prog
    this.prog += d
    let ev = 0
    if (Math.abs(d) > JUMP_M) ev |= this.spoil('cut')
    const w = car.wheels
    if (outside(w[0]) && outside(w[1]) && outside(w[2]) && outside(w[3])) ev |= this.spoil('off')
    this.record(car, before)
    if (this.prog >= this.goal) {
      const f = d > 0 ? Math.min(1, Math.max(0, (this.goal - before) / d)) : 1
      this.finish((this.ticks - 1 + f) * STEP)
      ev |= FINISHED
    }
    this.keep(car)
    return ev
  }

  private delta(s: number) {
    const L = this.lapLength
    const d = s - this.prevS
    return d > L / 2 ? d - L : d < -L / 2 ? d + L : d
  }

  private keep(car: TimedCar) {
    this.prevS = car.s
    this.prevLat = car.lat
    this.prevV = car.v
  }

  private spoil(why: InvalidWhy): number {
    if (!this.valid) return 0
    this.valid = false
    this.why = why
    return INVALID
  }

  /** Even samples in time, each placed within the step it falls in. */
  private record(car: TimedCar, before: number) {
    const t0 = this.time - STEP
    while (this.rn < REC_MAX && this.rn / REC_HZ <= this.time) {
      const f = this.ticks ? Math.min(1, Math.max(0, (this.rn / REC_HZ - t0) / STEP)) : 1
      this.put(car, before + (this.prog - before) * f, this.prevLat + (car.lat - this.prevLat) * f, this.prevV + (car.v - this.prevV) * f)
    }
  }

  private put(car: TimedCar, s: number, lat: number, v: number) {
    const i = this.rn++
    this.rs[i] = s
    this.rlat[i] = lat
    this.rv[i] = v
    this.rthr[i] = car.throttle
    this.rbrk[i] = car.brake > 0.05 ? 1 : 0
    this.rgear[i] = car.gear
    this.rdrs[i] = car.drsOpen > 0.5 ? 1 : 0
  }

  private finish(timeS: number) {
    this.running = false
    this.last = { timeS, valid: this.valid, why: this.why, trace: this.rn < REC_MAX ? this.trace(timeS) : null }
  }

  private trace(timeS: number): Trace {
    // One sample at or past the finish, on the line from the sample before through the finish itself.
    let n = this.rn
    if ((n - 1) / REC_HZ < timeS) {
      const p = n - 1
      const left = Math.max(1e-6, timeS - p / REC_HZ)
      const far = this.rs[p] + (this.goal - this.rs[p]) / (left * REC_HZ)
      this.rs[n] = far
      this.rlat[n] = this.rlat[p]
      this.rv[n] = this.rv[p]
      this.rthr[n] = this.rthr[p]
      this.rbrk[n] = this.rbrk[p]
      this.rgear[n] = this.rgear[p]
      this.rdrs[n] = this.rdrs[p]
      n++
    }
    const s = this.rs.slice(0, n)
    const far = s.slice()
    for (let i = 1; i < n; i++) if (far[i] < far[i - 1]) far[i] = far[i - 1]
    // The length is the whole track's: with the stretch's own, a pose at the finish would wrap round to its start.
    return {
      hz: REC_HZ, n, timeS, length: this.lapLength, s, far,
      lat: this.rlat.slice(0, n), v: this.rv.slice(0, n), throttle: this.rthr.slice(0, n),
      brake: this.rbrk.slice(0, n), gear: this.rgear.slice(0, n), drs: this.rdrs.slice(0, n),
    }
  }
}

/** What an attempt came to. */
export interface Attempt {
  corner: PracticeCorner
  timeS: number
  counted: boolean
  why: InvalidWhy | null
  /** Seconds to the best attempt before this one, + = slower; NaN when there was none. */
  gapS: number
  /** Now the best, and the ghost from the next attempt on. */
  best: boolean
  /** The first that counted here. */
  first: boolean
}

/** Best attempts on one track with one set of aids. They last for this visit even when storage does not work. */
export class PracticeBook {
  private readonly bests = new Map<string, Trace | null>()
  private readonly unsaved = new Set<PracticeCorner>()

  constructor(readonly raceId: string, readonly aids: Assists, readonly lapLength: number) {}

  best(c: PracticeCorner): Trace | null {
    let t = this.bests.get(c.id)
    if (t === undefined) this.bests.set(c.id, (t = loadAttempt(this.raceId, this.aids, c, this.lapLength)))
    return t
  }

  finish(corner: PracticeCorner, r: AttemptTime): Attempt {
    const old = this.best(corner)
    const counted = r.valid && r.trace != null
    const best = counted && (!old || r.timeS < old.timeS)
    if (best) {
      this.bests.set(corner.id, r.trace)
      this.unsaved.add(corner)
    }
    return { corner, timeS: r.timeS, counted, why: r.why, gapS: old ? r.timeS - old.timeS : NaN, best, first: best && !old }
  }

  /** Writes what has changed. Slow enough to keep out of a frame that is being driven. */
  save() {
    for (const c of this.unsaved) saveAttempt(this.raceId, this.aids, c, this.bests.get(c.id)!)
    this.unsaved.clear()
  }
}
