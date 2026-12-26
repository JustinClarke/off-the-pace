// Brake help: how fast the car may be at every point of the lap. Worked out once per road and kept; nothing here runs in step().
import { blurClosed, clamp, mod, smoothstep, wrapAngle } from '../../replay/onboard/math'
import type { TrackModel } from '../../replay/onboard/track'
import { coachLine } from '../coach/line'
import type { CarSpec } from './spec'

export interface HelpSpeeds {
  /** For someone who leaves the braking to the car: a tidy line that keeps off the edges, with grip to spare. */
  easy: Float64Array
  /** For someone who has been braking for themselves: only what no line could get round. */
  hard: Float64Array
}

const known = new WeakMap<TrackModel, { spec: CarSpec; speeds: HelpSpeeds }>()

export function helpSpeeds(m: TrackModel, spec: CarSpec): HelpSpeeds {
  const had = known.get(m)
  if (had?.spec === spec) return had.speeds
  const h = spec.help
  const speeds = { easy: limits(m, spec, h.easyRoad, h.easyGrip, h.easyFast, h.easyBrake), hard: limits(m, spec, 1, h.hardGrip, h.hardGrip, h.hardBrake) }
  known.set(m, { spec, speeds })
  return speeds
}

const lines = new WeakMap<TrackModel, Float64Array>()
/**
 * The line steering help leans towards: the one the coach paints. Taken from coach/line.ts, which knows nothing of the car, and not from
 * createCoach(), which needs this folder: that would go round in a circle. A test holds the two together.
 */
export function helpLine(m: TrackModel, spec: CarSpec): Float64Array {
  let lat = lines.get(m)
  if (!lat) lines.set(m, (lat = coachLine(m, spec.halfWidth + COACH_MARGIN).lat))
  return lat
}
/** USE.margin in coach/plan.ts, less half the car. */
const COACH_MARGIN = 0.75

/** Top speed at each sample of the road: what the bend allows, then backwards from each bend at the braking allowed. */
function limits(m: TrackModel, spec: CarSpec, road: number, grip: number, fast: number, braking: number): Float64Array {
  const { n } = m
  const lat = widestLine(m, spec.halfWidth + 0.2, road)
  const x = new Float64Array(n)
  const z = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    x[i] = m.x[i] - Math.cos(m.yaw[i]) * lat[i]
    z[i] = m.z[i] + Math.sin(m.yaw[i]) * lat[i]
  }
  const way = new Float64Array(n)
  const len = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = mod(i - 1, n)
    const b = (i + 1) % n
    way[i] = Math.atan2(x[b] - x[a], z[b] - z[a])
    len[i] = Math.max(0.1, Math.hypot(x[b] - x[i], z[b] - z[i]))
  }
  const bend = blurClosed(way.map((_, i) => wrapAngle(way[(i + 1) % n] - way[mod(i - 1, n)]) / (len[i] + len[mod(i - 1, n)])), m.step, 6)
  // m/s2 the tyres can give at v, the weaker axle, with load sensitivity.
  const hold = (v: number) => {
    const load = spec.mass * 9.81 + 0.5 * spec.rho * spec.downArea * v * v
    return (Math.min(spec.gripFront, spec.gripRear) * load * (load / 4 / spec.refLoad) ** -spec.loadSense) / spec.mass
  }
  const v = Float64Array.from(bend, (k) => {
    let s = TOP
    for (let j = 0; j < 30; j++) s = Math.min(TOP, 0.5 * s + 0.5 * Math.sqrt(((grip + (fast - grip) * smoothstep(45, 75, s)) * hold(s)) / Math.max(1e-5, Math.abs(k))))
    return s
  })
  for (let pass = 0; pass < 2; pass++) for (let i = n - 1; i >= 0; i--) {
    const b = v[(i + 1) % n]
    const g = hold(b)
    const side = Math.min(1, (b * b * Math.abs(bend[i])) / g)
    const a = Math.min(spec.brakeForce / spec.mass, braking * g * Math.sqrt(1 - side * side)) + 9.81 * m.slope[i]
    v[i] = Math.min(v[i], Math.sqrt(b * b + 2 * Math.max(1, a) * len[i]))
  }
  return v
}
const TOP = 110

/** The least bent line using this share of the road each side of its middle: relaxation, coarse nodes first. */
function widestLine(m: TrackModel, margin: number, road: number): Float64Array {
  let lat = new Float64Array(1)
  for (const size of [32, 16, 8]) {
    const n = Math.max(8, Math.round(m.length / size))
    const at = (i: number) => Math.round((i / n) * m.n) % m.n
    const lo = new Float64Array(n)
    const hi = new Float64Array(n)
    const next = new Float64Array(n)
    const nx = new Float64Array(n)
    const nz = new Float64Array(n)
    const px = new Float64Array(n)
    const pz = new Float64Array(n)
    const old = lat.length
    for (let i = 0; i < n; i++) {
      const j = at(i)
      const l = -Math.max(0, m.halfL[j] - margin)
      const r = Math.max(0, m.halfR[j] - margin)
      const mid = (l + r) / 2
      lo[i] = mid + (l - mid) * road
      hi[i] = mid + (r - mid) * road
      nx[i] = -Math.cos(m.yaw[j])
      nz[i] = Math.sin(m.yaw[j])
      const u = (i / n) * old
      const a = Math.floor(u)
      next[i] = clamp(lat[a] + (lat[(a + 1) % old] - lat[a]) * (u - a), lo[i], hi[i])
      px[i] = m.x[j] + nx[i] * next[i]
      pz[i] = m.z[j] + nz[i] * next[i]
    }
    lat = next
    // Bend at a point = how far it sits off the straight between its neighbours, across the line. Each point in turn moves to where
    // the squares of its own bend and its neighbours' add up to least.
    const ux = new Float64Array(n)
    const uz = new Float64Array(n)
    const ra = new Float64Array(n)
    const rb = new Float64Array(n)
    const w = new Float64Array(n)
    const g = m.length / n
    const off = (i: number, a: number, b: number) =>
      (px[a] * ra[i] + px[b] * rb[i] - px[i]) * ux[i] + (pz[a] * ra[i] + pz[b] * rb[i] - pz[i]) * uz[i]
    for (let it = 0; it < 600; it++) {
      if (it % 40 === 0) for (let i = 0; i < n; i++) {
        const a = i === 0 ? n - 1 : i - 1
        const b = i + 1 === n ? 0 : i + 1
        const la = Math.max(0.1, Math.hypot(px[i] - px[a], pz[i] - pz[a]))
        const lb = Math.max(0.1, Math.hypot(px[b] - px[i], pz[b] - pz[i]))
        const l = Math.max(0.1, Math.hypot(px[b] - px[a], pz[b] - pz[a]))
        ux[i] = -(pz[b] - pz[a]) / l
        uz[i] = (px[b] - px[a]) / l
        ra[i] = lb / (la + lb)
        rb[i] = la / (la + lb)
        w[i] = (((g * g) / (la * lb)) ** 2 * (la + lb)) / 2 / g
      }
      for (let i = 0; i < n; i++) {
        const a = i === 0 ? n - 1 : i - 1
        const b = i + 1 === n ? 0 : i + 1
        const ca = rb[a] * (nx[i] * ux[a] + nz[i] * uz[a])
        const co = nx[i] * ux[i] + nz[i] * uz[i]
        const cb = ra[b] * (nx[i] * ux[b] + nz[i] * uz[b])
        const slope = w[a] * ca * off(a, a === 0 ? n - 1 : a - 1, i) - w[i] * co * off(i, a, b) + w[b] * cb * off(b, i, b + 1 === n ? 0 : b + 1)
        const stiff = w[a] * ca * ca + w[i] * co * co + w[b] * cb * cb
        const to = clamp(lat[i] - (1.4 * slope) / Math.max(1e-9, stiff), lo[i], hi[i])
        px[i] += nx[i] * (to - lat[i])
        pz[i] += nz[i] * (to - lat[i])
        lat[i] = to
      }
    }
  }
  const wide = Float64Array.from({ length: m.n }, (_, i) => {
    const u = (i / m.n) * lat.length
    const a = Math.floor(u)
    return lat[a] + (lat[(a + 1) % lat.length] - lat[a]) * (u - a)
  })
  return blurClosed(wide, m.step, 4)
}
