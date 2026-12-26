// What a driver needs to know before getting there: how fast each metre of the racing line can be taken, where the heavy
// braking is, and how tight each corner is. No three.js here, so it can be tested alone.
import { blurClosed, clamp, mod, wrapAngle } from '../../replay/onboard/math'
import type { TrackModel } from '../../replay/onboard/track'

export interface Bend {
  text: string
  /** Where the road starts to turn, metres. */
  turnIn: number
  /** + = left. */
  k: number
  /** Slowest speed through it, m/s. */
  speed: number
  /** 3 = slow, 2 = medium, 1 = fast. */
  grade: 1 | 2 | 3
}

export interface BrakeZone {
  /** Where the braking begins and ends, metres. `to` can run past the lap length. */
  from: number
  to: number
  turnIn: number
  /** + = the corner goes left. */
  k: number
  drop: number
  /** Until here a driver has this corner to think about. */
  busyTo?: number
}

export interface LineModel {
  /** Metres right of the centreline, per track sample. */
  lat: Float32Array
  /** Target speed, m/s, per track sample. */
  v: Float32Array
  zones: BrakeZone[]
  bends: Bend[]
}

const G0 = 17
const AERO = 0.0052
const TOP = 92

/** Grip, m/s2: tyres plus downforce that grows with the square of speed. Round figures for one generic modern car. */
export const gripAt = (v: number) => Math.min(50, G0 + AERO * v * v)

export function buildLine(m: TrackModel, racingLine: ArrayLike<number> | null, corners: { number: number; letter: string; s: number }[]): LineModel {
  const { n, step } = m
  const raw = new Float64Array(n)
  if (racingLine && racingLine.length > 1) {
    const N = racingLine.length
    for (let i = 0; i < n; i++) {
      const u = (i / n) * N
      const a = Math.floor(u) % N
      const f = u - Math.floor(u)
      raw[i] = racingLine[a] * (1 - f) + racingLine[(a + 1) % N] * f
    }
  }
  const lat = Float32Array.from(blurClosed(raw, step, 5), (q, i) => clamp(q, -m.halfL[i] + 1, m.halfR[i] - 1))

  const x = new Float64Array(n)
  const z = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    x[i] = m.x[i] - Math.cos(m.yaw[i]) * lat[i]
    z[i] = m.z[i] + Math.sin(m.yaw[i]) * lat[i]
  }
  const head = new Float64Array(n)
  const ds = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    head[i] = Math.atan2(x[j] - x[i], z[j] - z[i])
    ds[i] = Math.max(0.2, Math.hypot(x[j] - x[i], z[j] - z[i]))
  }
  const bend = blurClosed(head.map((h, i) => wrapAngle(h - head[mod(i - 1, n)]) / ds[i]), step, 7)

  // Fastest speed grip allows, then what the brakes and the engine allow either side of it.
  const v = Float32Array.from(bend, (k) => {
    const q = Math.abs(k) - AERO
    const low = q > 1e-6 ? Math.sqrt(G0 / q) : TOP
    return Math.min(TOP, gripAt(low) >= 50 ? Math.sqrt(50 / Math.max(1e-5, Math.abs(k))) : low)
  })
  for (let q = 2 * n - 1; q >= 0; q--) {
    const i = q % n
    const next = v[(i + 1) % n]
    v[i] = Math.min(v[i], Math.sqrt(next * next + 2 * 0.86 * gripAt(next) * ds[i]))
  }
  for (let q = 0; q < 2 * n; q++) {
    const i = q % n
    const a = Math.min(11, 937 / Math.max(10, v[i])) - 0.0012 * v[i] * v[i]
    const j = (i + 1) % n
    v[j] = Math.min(v[j], Math.sqrt(Math.max(1, v[i] * v[i] + 2 * a * ds[i])))
  }

  const at = (i: number) => mod(i, n)
  /** Back up from the tightest point of a bend to where the road begins to turn that way. */
  const turnFrom = (peak: number, k: number, least: number) => {
    let t = peak
    const same = (i: number) => m.k[at(i)] * k > 0 && Math.abs(m.k[at(i)]) > Math.max(1 / 400, Math.abs(k) * 0.25)
    while (t > least && same(t - 1)) t--
    return t
  }

  const zones: BrakeZone[] = []
  let origin = 0
  for (let i = 1; i < n; i++) if (v[i] > v[origin]) origin = i
  for (let q = 0; q < n; ) {
    const i = origin + q
    if (v[at(i + 1)] >= v[at(i)] - 0.12) {
      q++
      continue
    }
    let e = i
    // A pause of a few metres is still the same stop.
    for (let gap = 0; gap < 5 && e - i < n; e++) gap = v[at(e + 1)] < v[at(e)] - 0.12 ? 0 : gap + 1
    const drop = v[at(i)] - v[at(e)]
    if (drop > 17) {
      let k = 0
      let peak = i
      for (let p = i; p < e + 15; p++) {
        if (Math.abs(m.k[at(p)]) <= Math.abs(k)) continue
        k = m.k[at(p)]
        peak = p
      }
      const t = turnFrom(peak, k, i)
      zones.push({ from: at(i) * step, to: at(i) * step + (e - i) * step, turnIn: at(t) * step, k, drop })
    }
    q = e - origin + 1
  }

  const bends: Bend[] = []
  const seen = new Set<string>()
  for (const c of corners) {
    const text = `${c.number}${c.letter}`
    if (seen.has(text)) continue
    seen.add(text)
    const mid = Math.round(c.s / step)
    const R = Math.round(45 / step)
    let k = 0
    let peak = mid
    let speed = Infinity
    for (let q = -R; q <= R; q++) {
      const i = at(mid + q)
      if (Math.abs(m.k[i]) > Math.abs(k)) {
        k = m.k[i]
        peak = mid + q
      }
      speed = Math.min(speed, v[i])
    }
    if (Math.abs(k) < 1 / 700) continue
    const t = turnFrom(peak, k, peak - 90)
    bends.push({ text, turnIn: at(t) * step, k, speed, grade: speed < 34 ? 3 : speed < 56 ? 2 : 1 })
  }
  return { lat, v, zones, bends }
}
