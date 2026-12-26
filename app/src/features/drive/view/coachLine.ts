// What the coach's plan looks like on the road: which metre is painted how, where the marks stand, and how the paint moves
// as the player's own speed changes. The coach decides; nothing here works out a braking point. No three.js.
import { clamp, damp, mod, smoothstep } from '../../replay/onboard/math'
import { sampleArray, type TrackModel } from '../../replay/onboard/track'
import type { CoachCorner, CoachNow, CoachPlan } from '../core/types'
import type { BrakeZone, LineModel } from './line'

/** Per track sample. */
export interface CoachPaint {
  /** Metres right of the centreline. */
  lat: Float32Array
  /** > 0: brake pedal. < 0: how far to lift, where no braking is needed. */
  slow: Float32Array
  /** Throttle where it is being fed back in, 0..1. */
  power: Float32Array
  /** 0..1: is this the way out of a corner? Fades once the throttle is down and there is no more to say. */
  exit: Float32Array
}

/** Past the place where full throttle is possible, the green goes on this far, metres. */
const EXIT_TAIL = 70

/** A place on the plan's lap, for a plan that need not have the track's own samples. */
function planAt(plan: CoachPlan, a: ArrayLike<number>, s: number): number {
  const u = mod(s / plan.step, plan.n)
  const i = Math.floor(u) % plan.n
  const f = u - Math.floor(u)
  return a[i] * (1 - f) + a[(i + 1) % plan.n] * f
}

export function paintPlan(m: TrackModel, plan: CoachPlan): CoachPaint {
  const lat = new Float32Array(m.n)
  const slow = new Float32Array(m.n)
  const power = new Float32Array(m.n)
  const exit = new Float32Array(m.n)
  for (let i = 0; i < m.n; i++) lat[i] = planAt(plan, plan.lat, i * m.step)
  const L = m.length
  /** Visits every sample from a to b, with the metres gone since a. */
  const each = (a: number, b: number, fn: (i: number, d: number) => void) => {
    const span = mod(b - a, L)
    for (let d = 0; d <= span; d += m.step) fn(Math.round(mod(a + d, L) / m.step) % m.n, d)
  }
  for (const c of plan.corners) {
    // Pedals belong to a corner. A twitch of the plan anywhere else is not worth a colour.
    if (c.brakeFrom !== null) each(c.brakeFrom - 4, c.fullFrom, (i) => (slow[i] = Math.max(0, planAt(plan, plan.brake, i * m.step))))
    each(c.turnIn - 60, c.apex, (i) => {
      const lift = 1 - planAt(plan, plan.throttle, i * m.step)
      if (c.brakeFrom === null && lift > 0.08 && slow[i] === 0) slow[i] = -clamp(lift, 0, 1)
    })
    const out = mod(c.fullFrom - c.apex, L)
    each(c.apex, c.fullFrom + EXIT_TAIL, (i, d) => {
      const t = planAt(plan, plan.throttle, i * m.step)
      // A corner taken flat has no way out to talk about.
      if (c.brakeFrom === null && out < 15) return
      power[i] = Math.max(power[i], d > out ? 1 : t)
      exit[i] = Math.max(exit[i], smoothstep(0.04, 0.16, t) * (d > out ? 1 - smoothstep(0, EXIT_TAIL, d - out) : 1))
    })
  }
  // Going again never covers up the next braking.
  for (let i = 0; i < m.n; i++) exit[i] *= 1 - smoothstep(0.02, 0.1, Math.abs(slow[i]))
  return { lat, slow, power, exit }
}

export type MarkKind = 'turn' | 'apex' | 'exit'
export interface CoachMark { kind: MarkKind; corner: number; s: number; lat: number; /** -1: the corner goes left. */ way: 1 | -1 }

/** Just outside the kerb, and always on this side of the wall. q = which side, + = right. */
export function besideRoad(m: TrackModel, s: number, q: 1 | -1): number {
  // The widest the road gets close by: some of them change width within a car's length.
  let half = 0
  for (let d = -8; d <= 8; d += 2) half = Math.max(half, sampleArray(m, q < 0 ? m.halfL : m.halfR, s + d))
  const verge = sampleArray(m, q < 0 ? m.vergeL : m.vergeR, s)
  const kerb = sampleArray(m, q < 0 ? m.kerbL : m.kerbR, s)
  return q * Math.min(verge - 0.1, Math.max(half + 0.15, Math.min(half + 1.35 * kerb + 0.55, verge - 0.45)))
}

/** The line has to come this near an edge, metres, before a mark there is good advice. */
const NEAR_EDGE = 3.6

export function planMarks(m: TrackModel, plan: CoachPlan): CoachMark[] {
  const out: CoachMark[] = []
  const L = m.length
  plan.corners.forEach((c, corner) => {
    if (c.brakeFrom === null) return
    const way = c.side === 'left' ? -1 : 1
    const add = (kind: MarkKind, s: number, q: 1 | -1) => out.push({ kind, corner, s: mod(s, L), lat: besideRoad(m, s, q), way })
    const gap = (s: number, q: 1 | -1) => sampleArray(m, q < 0 ? m.halfL : m.halfR, s) - q * planAt(plan, plan.lat, s)
    const outside = way < 0 ? 1 : -1
    add('turn', c.turnIn, outside)
    if (gap(c.apex, way) < NEAR_EDGE) add('apex', c.apex, way)
    // Where the line runs out to: its first closest approach to the outside, before the next corner begins.
    const next = plan.corners[(corner + 1) % plan.corners.length]
    const most = Math.min(200, next === c ? 200 : mod((next.brakeFrom ?? next.turnIn) - c.apex, L) - 5)
    let best = Infinity
    let at = 0
    for (let d = 15; d <= most; d += m.step) {
      const g = gap(c.apex + d, outside)
      if (g < best - 0.1) { best = g; at = d }
    }
    if (best < NEAR_EDGE) add('exit', c.apex + at, outside)
  })
  return out
}

/** The distance boards and corner boards, told by the plan, so they never say something else. */
export function lineOfPlan(m: TrackModel, base: LineModel, plan: CoachPlan): LineModel {
  const zones: BrakeZone[] = plan.corners.flatMap((c) => c.brakeFrom === null ? [] : [{
    from: c.brakeFrom, to: c.brakeFrom + mod(c.apex - c.brakeFrom, m.length), turnIn: c.turnIn,
    k: c.side === 'left' ? 1 : -1, drop: planAt(plan, plan.v, c.brakeFrom) - c.speed, busyTo: c.fullFrom,
  }])
  const bends = base.bends.map((b) => {
    let speed = Infinity
    for (let d = 0; d <= 90; d += m.step) speed = Math.min(speed, planAt(plan, plan.v, b.turnIn + d))
    return { ...b, speed, grade: speed < 34 ? 3 as const : speed < 56 ? 2 as const : 1 as const }
  })
  return { ...base, zones, bends }
}

/** Metres: more than this in one frame is a different braking point. */
const JUMP = 18

/** Seconds of warning before the brakes. */
export const LEAD_S = 2.4

/** The live part. Everything glides: advice may change in one frame, paint may not. */
export class CoachLive {
  /** 0..1: is there advice at all? */
  on = 0
  /** Metres ahead of the car: where to brake, where the plan's own braking has taken over, where the corner ends. */
  from = 0
  planned = 0
  end = 0
  /** Strength of the red: 0 = already slow enough, 1 = as planned, more = too fast. */
  gain = 0
  peak = 0
  /** Metres of amber before the braking point. */
  lead = 60
  /** 0..1: the countdown to the braking point; 1 = brake. */
  count = 0
  /** Throttle there is now, over what the plan has here. */
  boost = 0
  corner: CoachCorner | null = null
  /** Which corners the marks are for, and how far the change from one to the next has gone. */
  current = -1
  before = -1
  swap = 1
  private shift = 0
  private moving = false

  constructor(private readonly plan: CoachPlan, private readonly length: number) {}

  /** Metres from s to a, the short way round. */
  private ahead(a: number, s: number) {
    const L = this.length
    return mod(a - s + L / 2, L) - L / 2
  }

  /** How far the coach's braking point is from the plan's. */
  private asked(now: Readonly<CoachNow>, s: number) {
    const c = now.corner as CoachCorner
    return now.brakeInM - this.ahead(c.brakeFrom ?? c.turnIn, s)
  }

  update(now: Readonly<CoachNow> | null, s: number, v: number, dt: number, cut: boolean) {
    if (cut) this.on = 0
    this.on = damp(this.on, now ? 1 : 0, 0.18, dt)
    if (!now) return
    const c = now.corner
    const { plan } = this
    if (c !== this.corner || cut) {
      this.corner = c
      if (cut) this.before = -1
      else this.before = this.current
      this.current = c ? plan.corners.indexOf(c) : -1
      this.swap = 0
      // Begin as the plan has it: that is what was painted there a moment ago.
      this.shift = 0
      if (c && now.brakeInM > 60 && now.brakeInM < 400) this.shift = this.asked(now, s)
      this.gain = c && c.brakeFrom !== null ? 1 : 0
      this.count = 0
    }
    this.swap = Math.min(1, this.swap + dt / 0.35)
    this.lead = damp(this.lead, clamp(v * LEAD_S, 25, 230), 0.4, dt)
    const here = planAt(plan, plan.throttle, s)
    this.boost = damp(this.boost, now.phase === 'power' ? clamp(now.throttle - here, -1, 1) : 0, 0.15, dt)
    if (!c) {
      this.gain = damp(this.gain, 0, 0.2, dt)
      return
    }
    const planned = this.ahead(c.brakeFrom ?? c.turnIn, s)
    const asked = Number.isFinite(now.brakeInM)
    let want = 0
    if (!(asked && now.brakeInM > 0)) this.moving = false
    if (asked && now.brakeInM > 0) {
      const to = this.asked(now, s)
      // Another stop altogether, not the same one moving: fade, go there, and come back. Paint never races along the road.
      this.moving = Math.abs(to - this.shift) > (this.moving ? 1 : JUMP)
      if (this.moving && this.gain < 0.08) {
        this.shift = to
        this.moving = false
      } else if (!this.moving) this.shift = damp(this.shift, to, 0.16, dt)
      want = this.moving ? 0 : 1
    } else if (asked && now.brake > 0.02) {
      // On the brakes: what is wanted now, against what the plan has at this very place.
      const b = planAt(plan, plan.brake, s)
      want = clamp(now.brake / Math.max(0.25, planned > 0 ? c.brakePeak : b), 0, 1.25)
      this.shift = Math.min(this.shift, -planned)
    }
    if (want > 0) want *= 1 + 0.35 * clamp(now.over / 10, 0, 1)
    this.gain = damp(this.gain, want, want > this.gain ? 0.1 : this.moving ? 0.07 : 0.22, dt)
    this.from = planned + this.shift
    // Past its hardest point the plan's own shape says how much; before that it is the peak.
    this.planned = c.brakeFrom === null ? this.ahead(c.apex, s) : planned + 14
    this.end = this.ahead(c.apex, s) + Math.min(60, mod(c.fullFrom - c.apex, this.length))
    this.peak = Math.max(0.25, c.brakePeak)
    const near = !asked ? 0 : now.brakeInM > 0 ? clamp(1 - now.brakeInS / LEAD_S, 0, 1) : 1
    this.count = damp(this.count, near, 0.07, dt)
  }
}
