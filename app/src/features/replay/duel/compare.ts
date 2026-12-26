// Two laps against each other: the time gap at equal distance, corner by corner, and what the traces say caused it.
// Pure functions on plain arrays. Everything the page claims comes from here.
import { readAt, STEP_M, type LapTrace } from './lap'

/**
 * TOO CLOSE TO CALL
 *
 * A car's place on the track is measured about every 0.3 s and its speed and pedals every 0.24 s, then both are put on a
 * 0.25 s time base. Between samples the replay fills in, so the time gap between two cars at one point carries an error.
 *
 * That error can be measured, because the official sector times are taken by beams on the track and do not use these samples.
 * Over seven races (2018-2025, about 6,000 green laps) the gap was corrected at one beam and at the line, then compared with
 * the official gap at the other beam: 95 in 100 were within 0.04 to 0.12 s, depending on the race. In use, both beams
 * correct the gap, so points between them are closer still. A corner is won or lost only beyond 0.10 s.
 *
 * If this pair of laps needed a bigger correction than that at a beam, its own error is larger, and so is its limit.
 */
export const CORNER_CLOSE_S = 0.1

/**
 * CAUSES
 *
 * The brake is on or off, seen every 0.24 s and then moved to the nearest 0.25 s. One braking point is therefore uncertain by up to a
 * quarter of a second, and so is the difference between two of them (95 in 100 within 0.27 s). At 290 km/h that is 20 m, at 150 km/h
 * 10 m. The limit is a time, so it is long where the cars are fast. The speed trace, which does not depend on the brake
 * light, has to agree. The same limit holds for the throttle.
 */
export const PEDAL_CLOSE_S = 0.25
/**
 * Slowest point of a corner: the true minimum can fall between two samples. Sampling 1,500 laps half a step later moved it by
 * under 2 km/h in 99 of 100 corners. Two such errors, one per car, stay under 5.
 */
export const MID_CLOSE_KMH = 5
/** Average speed over a straight. Many samples, so the error is mostly how well the two laps line up. */
export const STRAIGHT_CLOSE_KMH = 4

export interface Corner { number: number; letter: string; s: number }

export interface Zone {
  /** "Turn 1", "Turns 6 and 7". The stretch from the line to the first braking point is "the run to Turn 1". */
  label: string
  /** Short form for the map: "T1", "T6-7", "Start". */
  short: string
  corners: Corner[]
  fromM: number
  /** Slowest point of the two laps together. null for the opening straight. */
  apexM: number | null
  toM: number
}

/** A dip this deep in the speed is a corner the drivers slow down for. */
const DIP_KMH = 14
/** How far below the straight's top speed counts as having slowed down. */
const LIFT_KMH = 6

const nice = (c: Corner) => `${c.number}${c.letter}`
const labelOf = (cs: Corner[]) => {
  if (cs.length === 1) return `Turn ${nice(cs[0])}`
  if (cs.length === 2) return `Turns ${nice(cs[0])} and ${nice(cs[1])}`
  return `Turns ${nice(cs[0])} to ${nice(cs[cs.length - 1])}`
}

function meanSpeed(a: LapTrace, b: LapTrace): Float64Array {
  const n = a.s.length
  const v = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const p = a.speed[i], q = b.speed[i]
    v[i] = Number.isNaN(p) ? q : Number.isNaN(q) ? p : (p + q) / 2
  }
  return v
}

/**
 * The one definition of where a corner begins and ends: from the first metre either car brakes or lifts for it to the first
 * metre either car does so for the next one. The straight after a corner belongs to that corner, because the speed down it
 * comes from the exit. The lap begins with the run from the line to the first braking point, which belongs to no corner of
 * this lap. The zones touch, so their gains add up to the whole lap.
 */
export function zonesOf(a: LapTrace, b: LapTrace, corners: Corner[]): Zone[] {
  const { s } = a
  const v = meanSpeed(a, b)
  const n = v.findIndex((x) => Number.isNaN(x))
  const end = n < 0 ? v.length : n
  if (end < 20) return []

  // Dips in the speed, deep enough on both sides to be a corner and not a ripple.
  const dips: { peak: number; low: number }[] = []
  let peak = 0
  let low = 0
  for (let i = 1; i < end; i++) {
    if (low === peak) {
      if (v[i] >= v[peak]) peak = low = i
      else low = i
      continue
    }
    if (v[i] < v[low]) low = i
    const deep = v[peak] - v[low] >= DIP_KMH
    if (deep && v[i] - v[low] >= DIP_KMH) {
      dips.push({ peak, low })
      peak = low = i
    } else if (!deep && v[i] >= v[peak]) peak = low = i
  }
  if (low > peak && v[peak] - v[low] >= DIP_KMH) dips.push({ peak, low })
  if (!dips.length) return []

  const onset = (t: LapTrace, d: { peak: number; low: number }) => {
    // Back from the slowest point to where this car was last at speed: later than a long flat-out peak, earlier than the apex.
    let top = -Infinity
    for (let i = d.peak; i <= d.low; i++) if (t.speed[i] > top) top = t.speed[i]
    let i = d.low
    while (i > d.peak && !(t.speed[i] >= top - LIFT_KMH)) i--
    return i
  }
  const starts = dips.map((d) => s[Math.min(onset(a, d), onset(b, d))])
  const last = s[s.length - 1]
  const used = new Set<Corner>()
  const zones: Zone[] = dips.map((d, k) => {
    const fromM = k === 0 && starts[0] < 80 ? 0 : starts[k]
    const toM = k + 1 < dips.length ? starts[k + 1] : last
    const inside = corners.filter((c) => c.s >= fromM - 40 && c.s < toM - 40 && !used.has(c))
    // A bend taken flat out on the way to the next braking point is road, not a corner to win.
    const real = inside.filter((c) => {
      const i = Math.min(end - 1, Math.round(c.s / STEP_M))
      return !(a.throttle[i] > 95 && b.throttle[i] > 95 && c.s > s[d.low] + 60)
    })
    const own = real.length ? real : inside.slice(0, 1)
    own.forEach((c) => used.add(c))
    return { label: own.length ? labelOf(own) : '', short: own.length ? `T${nice(own[0])}${own.length > 1 ? `-${nice(own[own.length - 1])}` : ''}` : '', corners: own, fromM, apexM: s[d.low], toM }
  })
  // A dip with no numbered corner is a lift on a straight, or traffic: it stays with the corner before it.
  const joined: Zone[] = []
  for (const z of zones) {
    const prev = joined[joined.length - 1]
    if (!z.corners.length && prev) prev.toM = z.toM
    else joined.push(z)
  }
  if (joined[0] && !joined[0].corners.length) joined[0] = { ...joined[0], label: 'the opening stretch', short: 'Start' }
  if (joined[0].fromM > 0) joined.unshift({ label: `the run to ${joined[0].corners.length ? `Turn ${nice(joined[0].corners[0])}` : 'the first corner'}`, short: 'Start', corners: [], fromM: 0, apexM: null, toM: joined[0].fromM })
  return joined
}

/**
 * 'in' and 'out' say only that the car was faster there: used when neither pedal nor slowest speed explains it.
 * 'lift' is about the other car: it came off the throttle where the winner stayed on it.
 */
export type CauseKind = 'brake' | 'mid' | 'throttle' | 'lift' | 'drs' | 'straight' | 'in' | 'out'
export interface Cause { kind: CauseKind; /** Metres or km/h, always in the winner's favour. */ by: number }

export interface ZoneGain extends Zone {
  /** Seconds gained by the first car. Negative: the second car gained. */
  gainS: number
  /** 0 = first car, 1 = second car, null = too close to call. */
  winner: 0 | 1 | null
  causes: Cause[]
  /** One of the cars was in the pit lane here: 0, 1, or null. Then no other cause is looked for. */
  pit: 0 | 1 | null
}

export interface Comparison {
  a: LapTrace
  b: LapTrace
  /** Time of b minus time of a at each point: above zero the first car is ahead. NaN beyond `reachedM`. */
  gap: Float64Array
  reachedM: number
  complete: boolean
  /** Whole-lap difference: official when complete, otherwise the gap at the last point both have reached. */
  diffS: number
  /** Both lap times came from official timing. */
  official: boolean
  winner: 0 | 1 | null
  zones: ZoneGain[]
  /** Too close to call below this, for one corner of this pair of laps. */
  closeS: number
  /** What was taken out of the gap at the two beams and the line, in seconds. */
  fix: { atM: number; s: number }[]
  /** Colour for the road at each point: -1..1, above zero the first car gains. 0 = too close to call. */
  paint: Float64Array
}

const lerpFix = (pins: { atM: number; s: number }[], s: number): number => {
  for (let i = 1; i < pins.length; i++) {
    if (s > pins[i].atM) continue
    const p = pins[i - 1], q = pins[i]
    return p.s + ((s - p.atM) / Math.max(1e-6, q.atM - p.atM)) * (q.s - p.s)
  }
  return pins[pins.length - 1].s
}

export function compareLaps(a: LapTrace, b: LapTrace, corners: Corner[], sectorEnds: [number, number] | null): Comparison {
  const n = a.s.length
  const L = a.s[n - 1]
  const reachedM = Math.min(a.reachedM, b.reachedM)
  const complete = a.complete && b.complete
  const raw = new Float64Array(n)
  for (let i = 0; i < n; i++) raw[i] = a.s[i] <= reachedM ? b.time[i] - a.time[i] : NaN

  // Each lap already ends exactly on its own official time. The beams hold the gap to the official one inside the lap too.
  const pins = [{ atM: 0, s: 0 }]
  if (sectorEnds) {
    for (const k of [0, 1] as const) {
      const p = a.sectorFixS[k], q = b.sectorFixS[k]
      if (p != null && q != null && sectorEnds[k] <= reachedM) pins.push({ atM: sectorEnds[k], s: q - p })
    }
  }
  if (complete) pins.push({ atM: L, s: 0 })
  const gap = raw.map((g, i) => g - lerpFix(pins, a.s[i]))
  const closeS = Math.max(CORNER_CLOSE_S, ...pins.map((p) => Math.abs(p.s)))

  const lastI = complete ? n - 1 : Math.min(n - 1, Math.floor(reachedM / STEP_M))
  const official = complete && a.timeS != null && b.timeS != null
  const diffS = official ? b.timeS! - a.timeS! : gap[lastI]

  const at = (s: number) => readAt(a, gap, Math.min(s, a.s[lastI]))
  const zones = a.hasCar && b.hasCar
    ? zonesOf(a, b, corners).filter((z) => complete || z.toM <= reachedM).map((z): ZoneGain => {
        const gainS = at(z.toM) - at(z.fromM)
        const winner = Math.abs(gainS) < closeS ? null : gainS > 0 ? 0 : 1
        const pit = inPit(a, z) ? 0 : inPit(b, z) ? 1 : null
        return { ...z, gainS, winner, pit, causes: winner == null || pit != null ? [] : causesOf(winner ? b : a, winner ? a : b, z, (s) => (winner ? -at(s) : at(s))) }
      })
    : []
  // The clock at the line settles a finished lap to the millisecond. A lap still running has only the samples.
  const winner = complete ? (Math.abs(diffS) < 0.0005 ? null : diffS > 0 ? 0 : 1) : Math.abs(diffS) < closeS ? null : diffS > 0 ? 0 : 1
  return { a, b, gap, reachedM, complete, diffS, official, winner, zones, closeS, fix: pins, paint: paintOf(a.s, gap, zones, lastI) }
}

/** Where a car first brakes for a zone, in metres: the start of the last run of braking that reaches the slowest point. */
export function brakePoint(t: LapTrace, z: Zone): number | null {
  if (z.apexM == null) return null
  const from = Math.max(0, Math.floor((z.fromM - 60) / STEP_M))
  const to = Math.min(t.s.length - 1, Math.round(z.apexM / STEP_M))
  for (let i = from; i <= to; i++) {
    if (Number.isNaN(t.brake[i])) return null
    if (t.brake[i] === 1 && (i === from ? false : t.brake[i - 1] === 0)) return t.s[i]
  }
  return null
}

/** How far apart two braking points must be before one is called later, in metres, for a car braking at `s`. */
export const brakeLimitM = (t: LapTrace, s: number) => (PEDAL_CLOSE_S * readAt(t, t.speed, s)) / 3.6

/**
 * Where a car first goes back past half throttle around the slowest point. The first time counts: many corners have a second
 * lift on the way out, and waiting for the last one would turn a small hesitation into a hundred metres. A blip on a
 * down-change does not hold for 10 m.
 */
export function throttlePoint(t: LapTrace, z: Zone): number | null {
  if (z.apexM == null) return null
  const from = Math.max(0, Math.round((z.apexM - 60) / STEP_M))
  const to = Math.min(t.s.length - 1, Math.floor(z.toM / STEP_M))
  const hold = Math.round(10 / STEP_M)
  let lifted = false
  for (let i = from; i <= to; i++) {
    if (Number.isNaN(t.throttle[i])) return null
    if (t.throttle[i] < 40) lifted = true
    if (!lifted || t.throttle[i] < 50) continue
    let ok = true
    for (let k = i; k <= Math.min(to, i + hold); k++) if (t.throttle[k] < 40) ok = false
    if (ok) return t.s[i]
  }
  return null
}

export function slowest(t: LapTrace, z: Zone): { v: number; s: number } | null {
  if (z.apexM == null) return null
  let v = Infinity
  let s = z.apexM
  for (let i = Math.round(z.fromM / STEP_M); i < t.s.length && t.s[i] <= Math.min(z.toM, z.apexM + 80); i++) {
    if (Number.isNaN(t.speed[i])) return null
    if (t.speed[i] < v) { v = t.speed[i]; s = t.s[i] }
  }
  return Number.isFinite(v) ? { v, s } : null
}

/** The pit lane is timed from a line that can sit just past the start line, so the row's own in and out marks count too. */
const inPit = (t: LapTrace, z: Zone) => {
  if ((t.row.pitIn && z.toM === t.s[t.s.length - 1]) || (t.row.pitOut && z.fromM === 0)) return true
  for (let i = Math.ceil(z.fromM / STEP_M); i < t.s.length && t.s[i] < z.toM; i++) if (t.pit[i]) return true
  return false
}

const mean = (t: LapTrace, v: Float64Array, from: number, to: number): number => {
  let sum = 0, n = 0
  for (let i = Math.ceil(from / STEP_M); i < t.s.length && t.s[i] <= to; i++) {
    if (Number.isNaN(v[i])) return NaN
    sum += v[i]
    n++
  }
  return n ? sum / n : NaN
}

/** Where a car comes off the throttle on the way into a zone. */
export function liftPoint(t: LapTrace, z: Zone): number | null {
  if (z.apexM == null) return null
  for (let i = Math.max(0, Math.floor((z.fromM - 60) / STEP_M)); i < t.s.length && t.s[i] <= z.apexM; i++) {
    if (Number.isNaN(t.throttle[i])) return null
    if (t.throttle[i] < 50) return t.s[i]
  }
  return null
}

/**
 * What the traces show the winner did better, the one that brought most time first. A cause needs three things: the difference
 * is beyond the sampling limit, it points the right way, and at least a fifth of the gain came in that part of the corner.
 */
function causesOf(w: LapTrace, l: LapTrace, z: Zone, lead: (s: number) => number): Cause[] {
  const total = lead(z.toM) - lead(z.fromM)
  const share = (from: number, to: number) => (to > from ? (lead(to) - lead(from)) / total : 0)
  const found: (Cause & { share: number })[] = []
  const add = (kind: CauseKind, by: number, part: number, least = 0.2) => { if (part >= least) found.push({ kind, by, share: part }) }
  if (z.apexM == null) {
    const by = mean(w, w.speed, z.fromM, z.toM) - mean(l, l.speed, z.fromM, z.toM)
    if (by >= STRAIGHT_CLOSE_KMH) add(drsOnly(w, l, z.fromM, z.toM) ? 'drs' : 'straight', by, 1)
    return found.map(({ kind, by }) => ({ kind, by }))
  }

  const bw = brakePoint(w, z), bl = brakePoint(l, z)
  const lw = liftPoint(w, z), ll = liftPoint(l, z)
  const mw = slowest(w, z), ml = slowest(l, z)
  // Slowing down is braking for its first two thirds; the last third, up to 60 m past the slowest point, is the middle.
  const split = bw != null && bw < z.apexM ? bw + (z.apexM - bw) * 0.66 : Math.max(z.fromM, z.apexM - 60)
  const middle = Math.min(z.toM, z.apexM + 60)
  if (bw != null && bl != null) {
    const by = bw - bl
    // The speed trace has to say the same: between the two braking points the later car is the faster one.
    const faster = mean(w, w.speed, bl, bw + 30) - mean(l, l.speed, bl, bw + 30)
    // Lifting early and rolling to a late braking point is saving fuel or tyres, not winning on the brakes.
    const coasted = lw != null && ll != null && lw < ll - 2 * STEP_M
    if (by >= brakeLimitM(l, bl) && faster > MID_CLOSE_KMH && !coasted) add('brake', by, share(z.fromM, split))
  }
  if (mw && ml && mw.v - ml.v >= MID_CLOSE_KMH) add('mid', mw.v - ml.v, share(split, middle))
  const tw = throttlePoint(w, z), tl = throttlePoint(l, z)
  if (tw != null && tl != null) {
    const by = tl - tw
    const v = readAt(l, l.speed, tl) / 3.6
    const faster = mean(w, w.speed, tw, tl + 40) - mean(l, l.speed, tw, tl + 40)
    if (by >= PEDAL_CLOSE_S * v && faster > 2) add('throttle', by, share(tw, Math.min(z.toM, tl + 150)))
  }
  const off = tl == null ? null : letOff(w, l, Math.max(tl, z.apexM), z.toM)
  if (off) add('lift', off.to - off.from, share(off.from, z.toM))
  // The straight: from 200 m after the slowest point to the next braking zone, when there is one worth the name.
  const run = z.apexM + 200
  if (z.toM - run >= 200) {
    const by = mean(w, w.speed, run, z.toM) - mean(l, l.speed, run, z.toM)
    if (by >= STRAIGHT_CLOSE_KMH) add(drsOnly(w, l, run, z.toM) ? 'drs' : 'straight', by, share(run, z.toM))
  }
  if (!found.length) {
    for (const [kind, from, to] of [['in', z.fromM, z.apexM], ['out', z.apexM, Math.min(z.toM, run)]] as const) {
      const by = mean(w, w.speed, from, to) - mean(l, l.speed, from, to)
      if (by >= STRAIGHT_CLOSE_KMH) add(kind, by, share(from, to), 0.35)
    }
  }
  return found.sort((p, q) => q.share - p.share).map(({ kind, by }) => ({ kind, by }))
}

/**
 * A stretch after the corner where one car was off the throttle and the other flat out. It has to last twice the sampling
 * limit, so a gear change or a single odd sample is not taken for a decision to lift.
 */
function letOff(w: LapTrace, l: LapTrace, from: number, to: number): { from: number; to: number } | null {
  let start = -1
  for (let i = Math.ceil(from / STEP_M); i < w.s.length && w.s[i] <= to; i++) {
    const on = l.throttle[i] < 20 && w.throttle[i] > 80
    if (on && start < 0) start = i
    if (on && l.time[i] - l.time[start] >= PEDAL_CLOSE_S * 2) {
      let end = i
      while (end + 1 < w.s.length && w.s[end + 1] <= to && l.throttle[end + 1] < 20) end++
      return { from: w.s[start], to: w.s[end] }
    }
    if (!on) start = -1
  }
  return null
}

/** The first car had its rear flap open for a good part of the stretch and the second never did. */
function drsOnly(w: LapTrace, l: LapTrace, from: number, to: number): boolean {
  let open = 0, other = 0, n = 0
  for (let i = Math.ceil(from / STEP_M); i < w.s.length && w.s[i] <= to; i++) {
    if (Number.isNaN(w.drs[i]) || Number.isNaN(l.drs[i])) return false
    n++
    if (w.drs[i] === 2) open++
    if (l.drs[i] === 2) other++
  }
  return n > 0 && open / n > 0.3 && other === 0
}

/** The gain per 100 m that gets the full colour. */
const FULL_S = 0.12

/**
 * Paint follows the verdict: a corner that is too close to call stays pale all the way. In a corner someone won, the metres
 * where they were pulling clear get their colour, stronger where it was quicker.
 */
function paintOf(s: Float64Array, gap: Float64Array, zones: ZoneGain[], lastI: number): Float64Array {
  const out = new Float64Array(s.length)
  const half = Math.round(75 / STEP_M)
  for (const z of zones) {
    if (z.winner == null) continue
    const sign = z.winner ? -1 : 1
    for (let i = Math.ceil(z.fromM / STEP_M); i <= lastI && s[i] < z.toM; i++) {
      const p = Math.max(0, i - half), q = Math.min(lastI, i + half)
      const rate = ((gap[q] - gap[p]) * sign * 100) / (s[q] - s[p])
      if (rate > 0.008) out[i] = sign * Math.min(1, rate / FULL_S)
    }
  }
  return out
}

/** The corners someone clearly won, biggest first. */
export const decisive = (c: Comparison, max = 3): ZoneGain[] =>
  c.zones.filter((z) => z.winner != null).sort((x, y) => Math.abs(y.gainS) - Math.abs(x.gainS)).slice(0, max)
