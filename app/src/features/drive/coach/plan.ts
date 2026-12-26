// A lap an ordinary player can copy: line, speed, pedals and corners. Worked out once per road.
import { blurClosed, clamp, mod, smoothstep } from '../../replay/onboard/math'
import type { TrackModel } from '../../replay/onboard/track'
import { zonesOf } from '../core/review'
import type { CoachCorner, CoachPlan, LoadedTrack } from '../core/types'
import { SPEC } from '../physics'
import { coachLine } from './line'
import { limitsOf, TOP, type Limits } from './limits'

/**
 * How much of the car the plan spends. A good amateur, not the limit: about a seventh of the cornering grip is kept back in slow
 * bends and a fifth in fast ones, where a slip costs most; braking keeps back a fifth of the grip and never asks for the whole pedal.
 */
export const USE = {
  /** Metres from the road edge to the middle of the car: half the car and 0.75 m to spare. */
  margin: SPEC.halfWidth + 0.75,
  corner: 0.86,
  fast: 0.8,
  brake: 0.8,
  /** How much brake may be carried into the bend: the brake left at a share x of the cornering is 1 - x^trail. 2 or more = an expert. */
  trail: 1.6,
  pedal: 0.88,
  /** Share of the rear tyres' grip, cornering and pushing together. */
  power: 0.9,
}
/** The car itself, for "too fast to make it". */
const EDGE = { corner: 0.97, fast: 0.97, brake: 0.95, trail: 2.5, pedal: 1 }

export interface Road {
  plan: CoachPlan
  car: Limits
  k: Float64Array
  len: Float64Array
  slope: Float32Array
  /** Fastest speed from which the plan's braking still makes everything ahead; and the car's own. */
  lim: Float64Array
  edge: Float64Array
  /** Speed change along lim, m/s2 when driven at it. Negative = slowing. */
  rate: Float64Array
  /** Pedal needed to follow lim. */
  foot: Float64Array
  /** The hardest pedal still to come in this stop: tells a stop from a lift. */
  stop: Float64Array
  /** 1 where all this slowing is a lift, no brakes. */
  lift: Uint8Array
  /** Speed at the next slowest point. */
  dip: Float64Array
  /** Where lim stops falling, as a speed: what this stop is down to. */
  floor: Float64Array
  /** Metres to that place. */
  far: Float64Array
  /** Which corner each sample belongs to, and where each corner's stretch ends (sample). */
  owner: Int16Array
}

export function makeRoad(t: LoadedTrack): Road {
  const m = t.model
  const { n } = m
  const car = limitsOf(SPEC)
  const { lat, k, len } = coachLine(m, USE.margin)
  const lim = envelope(m, car, k, len, USE)
  const edge = envelope(m, car, k, len, EDGE)
  softenDabs(m, car, k, len, lim)

  // The engine's side: from the slowest point forwards, twice round.
  const v = Float64Array.from(lim)
  let o = 0
  for (let i = 1; i < n; i++) if (v[i] < v[o]) o = i
  for (let q = 0; q < 2 * n; q++) {
    const i = (o + q) % n
    const j = (i + 1) % n
    const a = drive(car, v[i], k[i], 1) - car.drag(v[i]) - 9.81 * m.slope[i]
    v[j] = Math.min(v[j], Math.sqrt(Math.max(4, v[i] * v[i] + 2 * a * len[i])))
  }

  const rate = slowing(lim, len)
  const foot = Float64Array.from(rate, (a, i) => clamp((-a - car.lift(lim[i]) - 9.81 * m.slope[i]) / car.pedal, 0, 1))
  const stop = Float64Array.from(foot)
  for (let q = 2 * n - 1; q >= 0; q--) if (rate[q % n] < -1) stop[q % n] = Math.max(foot[q % n], stop[(q + 1) % n])
  const whole = Float64Array.from(stop)
  for (let q = 1; q < 2 * n; q++) if (rate[q % n] < -1 && rate[(q - 1) % n] < -1) whole[q % n] = Math.max(whole[q % n], whole[(q - 1) % n])
  const lift = Uint8Array.from(whole, (x, i) => (rate[i] < -1 && x < 0.12 ? 1 : 0))
  const real = slowing(v, len)
  const brake = Float64Array.from(real, (a, i) => clamp((-a - car.lift(v[i]) - 9.81 * m.slope[i]) / car.pedal, 0, 1))
  const throttle = Float64Array.from(real, (a, i) => throttleFor(car, v[i], k[i], a + 9.81 * m.slope[i]))
  // Feet take a tenth of a second or so to move.
  const b = blurClosed(brake, m.step, 4)
  const g = blurClosed(throttle, m.step, 4)
  for (let i = 0; i < n; i++) {
    if (b[i] < 0.03) b[i] = 0
    if (b[i] > 0) g[i] = 0
    if (g[i] > 0.96) g[i] = 1
  }

  const dip = dips(v, o)
  const floor = dips(lim, o, 0.5)
  const far = new Float64Array(n)
  for (let q = 2 * n - 1; q >= 0; q--) {
    const i = q % n
    const j = (i + 1) % n
    far[i] = floor[i] === floor[j] && lim[i] > floor[i] ? far[j] + len[i] : 0
  }

  const plan: CoachPlan = { n, step: m.step, lat: Float32Array.from(lat), v: Float32Array.from(v), brake: Float32Array.from(b), throttle: Float32Array.from(g), corners: [] }
  const owner = new Int16Array(n)
  findCorners(t, plan, k, car, owner)
  return { plan, car, k, len, slope: m.slope, lim, edge, rate, foot, stop, lift, dip, floor, far, owner }
}

/** Speed at the next slowest point ahead of each sample. `o` is the slowest of all. A smaller rise does not make two of one. */
function dips(v: Float64Array, start: number, rise = 3): Float64Array {
  let o = start
  for (let i = 0; i < v.length; i++) if (v[i] < v[o]) o = i
  const n = v.length
  const dip = new Float64Array(n)
  let low = v[o]
  let top = low
  for (let q = n; q > 0; q--) {
    const i = (o + q) % n
    top = Math.max(top, v[i])
    if (v[i] < low) low = top = v[i]
    else if (top > v[i] + rise && v[i] <= v[mod(i - 1, n)]) low = top = v[i]
    dip[i] = low
  }
  return dip
}

const slowing = (v: Float64Array, len: Float64Array) =>
  blurClosed(Float64Array.from(v, (x, i) => (v[(i + 1) % v.length] ** 2 - x * x) / 2 / len[i]), 1, 1)

/** m/s2 the car can push at v while bending by k, at this throttle. */
export function drive(car: Limits, v: number, k: number, throttle: number): number {
  const side = Math.min(1, (v * v * Math.abs(k)) / car.hold(v))
  return Math.min(throttle * car.engine(v), car.push(v) * Math.sqrt(Math.max(0.01, USE.power * USE.power - side * side)))
}

/** Pedal for this change of speed: never more than the tyres can use. Bending costs a little drag of its own. */
export function throttleFor(car: Limits, v: number, k: number, a: number): number {
  const most = drive(car, v, k, 1)
  const side = v * v * Math.abs(k)
  const want = a + car.drag(v) + side * 0.045
  // Within a whisker of all the car can do = all it can do.
  const got = want > most * 0.97 ? most : Math.max(0, want)
  return clamp(got / car.engine(v), 0, 1)
}

/** What the bends allow, then backwards from each at the braking allowed. */
function envelope(m: TrackModel, car: Limits, k: Float64Array, len: Float64Array, use: { corner: number; fast: number; brake: number; trail: number; pedal: number }): Float64Array {
  const { n } = m
  const spend = (v: number) => (use.corner + (use.fast - use.corner) * smoothstep(45, 75, v)) * car.hold(v)
  const v = Float64Array.from(k, (c) => {
    let s = TOP
    for (let j = 0; j < 30; j++) s = Math.min(TOP, 0.5 * s + 0.5 * Math.sqrt(spend(s) / Math.max(1e-5, Math.abs(c))))
    return s
  })
  for (let pass = 0; pass < 2; pass++) for (let i = n - 1; i >= 0; i--) {
    const b = v[(i + 1) % n]
    const side = Math.min(1, (b * b * Math.abs(k[i])) / spend(b))
    const a = Math.min(use.pedal * car.pedal, use.brake * car.hold(b) * (1 - side ** use.trail)) + car.lift(b) * 0.9 + 9.81 * m.slope[i]
    v[i] = Math.min(v[i], Math.sqrt(b * b + 2 * Math.max(1, a) * len[i]))
  }
  return v
}

/** Nobody dabs the brakes to lose 10 km/h, or brushes them for a whole bend: where that is all it takes, lift a little sooner instead. */
function softenDabs(m: TrackModel, car: Limits, k: Float64Array, len: Float64Array, lim: Float64Array) {
  const { n } = m
  let top = 0
  for (let i = 1; i < n; i++) if (lim[i] > lim[top]) top = i
  for (let q = n; q > 0; q--) {
    const e = (top + q) % n
    if (!(lim[e] <= lim[(e + 1) % n] && lim[e] < lim[mod(e - 1, n)])) continue
    // The speed a flat-out car could carry here is what decides how much there is to lose.
    let drop = 0
    let hard = 0
    for (let j = 1; j * m.step < 250; j++) {
      const i = mod(e - j, n)
      if (lim[i] < lim[mod(i + 1, n)]) break
      drop = Math.max(drop, Math.min(lim[i], 92) - lim[e])
      const next = lim[mod(i + 1, n)]
      if (lim[i] < 92) hard = Math.max(hard, ((lim[i] ** 2 - next ** 2) / 2 / len[i] - car.lift(lim[i]) - 9.81 * m.slope[i]) / car.pedal)
    }
    if (drop > 3.5 && hard > 0.16) continue
    let b = lim[e]
    for (let j = 1; j * m.step < 200; j++) {
      const i = mod(e - j, n)
      b = Math.sqrt(b * b + 2 * Math.max(1, car.lift(b) * 0.85 + 9.81 * m.slope[i] + 0.03 * b * b * Math.abs(k[i])) * len[i])
      if (b >= lim[i] && j > 3) break
      lim[i] = Math.min(lim[i], b)
    }
  }
}

function findCorners(t: LoadedTrack, plan: CoachPlan, k: Float64Array, car: Limits, owner: Int16Array) {
  const { n, step, v, brake, throttle } = plan
  const named = t.file.track.corners?.length ? stopsOf(t.file.track.corners, zonesOf(t.file.track).filter((z) => z.apexTo > 0), plan) : unnamed(plan)
  const at = (s: number) => mod(Math.round(s / step), n)
  const G = named.length
  if (!G) return
  // One corner's stretch ends, and the next begins, at the fastest point between them.
  const cut = named.map((z, g) => {
    const a = at(z.apexTo)
    const b = at(named[(g + 1) % G].apexFrom)
    const span = G === 1 ? n : mod(b - a, n)
    let best = a
    for (let q = 0; q <= span; q++) if (v[(a + q) % n] >= v[best] - 0.01) best = (a + q) % n
    return best
  })
  named.forEach((z, g) => {
    const from = cut[(g + G - 1) % G]
    const span = mod(cut[g] - from, n) || n
    for (let q = 0; q < span; q++) owner[(from + q) % n] = g
    let e = 0
    for (let q = 0; q < span; q++) if (v[(from + q) % n] < v[(from + e) % n] - 1e-3) e = q
    // Flat through here: the slowest point says nothing about the bend, so the tightest does.
    const first = mod(at(z.apexFrom) - from, n)
    const last = mod(at(z.apexTo) - from, n)
    let tight = Math.min(first, span - 1)
    const pad = Math.round(50 / step)
    for (let q = Math.max(0, first - pad); q <= Math.min(span - 1, last + pad); q++) if (Math.abs(k[(from + q) % n]) > Math.abs(k[(from + tight) % n])) tight = q
    // The stop that matters: of all the braking before the slowest point, the one that sheds most. A chicane can have two.
    let hard = 0
    let start = -1
    let end = e
    for (let q = 0, a = -1, last = -1, peak = 0, most = 0; q <= e + 1; q++) {
      const x = q <= e ? brake[(from + q) % n] : 0
      if (x > 0.04) {
        if (a < 0) a = q
        last = q
        peak = Math.max(peak, x)
      }
      // Under 0.8 s off the brakes is still the same stop: the live advice holds on for as long.
      if (a >= 0 && (q > e || (q - last) * step > 0.8 * v[(from + q) % n])) {
        const shed = v[(from + a) % n] ** 2 - v[(from + last) % n] ** 2
        if (peak >= 0.12 && shed > most) {
          most = shed
          start = a
          end = Math.min(e, last + Math.round(15 / step))
          hard = peak
        }
        a = -1
        peak = 0
      }
    }
    if (start < 0) {
      let slow = false
      for (let q = 0; q < span; q++) if (throttle[(from + q) % n] < 0.9) slow = true
      if (!slow || e === 0) e = tight
      end = e
    }
    const ia = (from + e) % n
    // Which way it goes: the tightest place where that stop ends. Then back to where the line starts to bend that way.
    let peak = end
    for (let q = Math.max(0, end - Math.round(25 / step)); q <= Math.min(span - 1, end + Math.round(15 / step)); q++) if (Math.abs(k[(from + q) % n]) > Math.abs(k[(from + peak) % n])) peak = q
    const bend = k[(from + peak) % n]
    const side = bend > 0 ? 1 : -1
    let turn = Math.min(peak, e)
    const to = turn
    while (turn > 0 && (to - turn) * step < 200 && k[(from + turn - 1) % n] * side > Math.max(1 / 600, Math.abs(bend) * 0.2)) turn--
    let full = e
    while (full < span - 1 && throttle[(from + full) % n] < 0.92) full++
    const c: CoachCorner = {
      label: z.label, side: side > 0 ? 'left' : 'right', brakeFrom: start < 0 ? null : ((from + start) % n) * step,
      turnIn: ((from + turn) % n) * step, apex: ia * step, fullFrom: ((from + full) % n) * step, speed: v[ia], gear: car.gear(v[ia]), brakePeak: start < 0 ? 0 : hard,
    }
    plan.corners.push(c)
  })
}

interface Named { label: string; apexFrom: number; apexTo: number }

/** The review's groups, but a group with a second real stop inside is told as two corners: each stop needs its own warning. */
function stopsOf(turns: LoadedTrack['file']['track']['corners'], groups: Named[], plan: CoachPlan): Named[] {
  const { n, step, v, brake } = plan
  const pad = Math.round(60 / step)
  const at = (s: number) => Math.round(s / step)
  const out: Named[] = []
  const add = (g: typeof turns) => {
    const a = `${g[0].number}${g[0].letter}`
    const b = `${g[g.length - 1].number}${g[g.length - 1].letter}`
    out.push({ label: g.length === 1 ? `Turn ${a}` : `Turns ${a} ${g.length === 2 ? 'and' : 'to'} ${b}`, apexFrom: g[0].s, apexTo: g[g.length - 1].s })
  }
  for (const z of groups) {
    let run: typeof turns = []
    for (const c of turns.filter((q) => q.s >= z.apexFrom && q.s <= z.apexTo).sort((a, b) => a.s - b.s)) {
      const last = run[run.length - 1]
      if (last) {
        const a = at(last.s)
        const b = at(c.s)
        let top = a
        for (let i = a; i <= b; i++) if (v[mod(i, n)] > v[mod(top, n)]) top = i
        let before = Infinity
        let after = Infinity
        let hard = 0
        for (let i = a - pad; i <= top; i++) before = Math.min(before, v[mod(i, n)])
        for (let i = top; i <= b + pad; i++) {
          after = Math.min(after, v[mod(i, n)])
          hard = Math.max(hard, brake[mod(i, n)])
        }
        const peak = v[mod(top, n)]
        if (peak - before > 3 && peak - after > 3 && hard > 0.15) {
          add(run)
          run = []
        }
      }
      run.push(c)
    }
    if (run.length) add(run)
  }
  return out
}

/** A road without corner names: every place the plan slows down. */
function unnamed(plan: CoachPlan) {
  const { n, step, v } = plan
  const out: { label: string; apexFrom: number; apexTo: number }[] = []
  for (let i = 0; i < n; i++) {
    let low = true
    let up = 0
    for (let q = -Math.round(60 / step); q <= Math.round(60 / step); q++) {
      const x = v[mod(i + q, n)]
      if (x < v[i] || (x === v[i] && q < 0)) low = false
      up = Math.max(up, x - v[i])
    }
    if (low && up > 3) out.push({ label: `Corner ${out.length + 1}`, apexFrom: i * step, apexTo: i * step })
  }
  return out
}
