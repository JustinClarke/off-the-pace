// The circuit as arrays: a smoothed centreline with a level (never twisting) frame, widths that cannot fold over
// themselves, kerbs, bridges and the pit lane. World axes: X = east, Y = up, Z = south, so nothing is mirrored.
import type { TrackData } from '../core/types'
import { blurClosed, clamp, minClosed, mod, smoothstep, wrapAngle } from './math'

/** Drawn conventions, metres. The data holds no track width. */
export const ROAD_HALF = 6
export const VERGE = 15
export const PIT_HALF = 3.4
/** The pit lane sits a touch above the verge it is drawn over. */
export const PIT_LIFT = 0.06
/** From the edge of the lane to the garage doors. */
export const APRON = 4.6
const BRIDGE_CLEARANCE = 6.6
const KERB_ROOM = 2.5

export interface TrackModel {
  n: number
  step: number
  length: number
  /** World = (x - ox, z - oy, -(y - oz)) in race-frame metres. */
  ox: number
  oy: number
  oz: number
  x: Float32Array
  y: Float32Array
  z: Float32Array
  /** Heading, unwrapped along the lap. +yaw = turning left. */
  yaw: Float64Array
  /** Total heading change over one lap (+-2 PI, or 0 for a figure of eight). */
  turn: number
  /** Heading averaged over a few hundred metres, for the helicopter. */
  calmYaw: Float64Array
  slope: Float32Array
  /** 1 / radius, + = left. */
  k: Float32Array
  halfL: Float32Array
  halfR: Float32Array
  vergeL: Float32Array
  vergeR: Float32Array
  kerbL: Float32Array
  kerbR: Float32Array
  /** 1 where this stretch is a bridge over another part of the lap. */
  bridge: Float32Array
  pit: PitModel | null
  /** Between the road and the wall is paving, not grass. */
  paved?: true
}

export interface PitModel {
  n: number
  step: number
  x: Float32Array
  y: Float32Array
  z: Float32Array
  yaw: Float64Array
  /** +1: the garages are on the right of a car in the lane, -1: on the left. */
  side: 1 | -1
  /** Signed metres right of the racing line at each point. */
  lat: Float32Array
  sIn: number
  /** Metres along the centreline between entry and exit. */
  span: number
  /** Pit index for evenly spaced steps of centreline distance from sIn. */
  map: Float32Array
}

export interface PathPoint {
  x: number
  y: number
  z: number
  yaw: number
  slope: number
  k: number
}
export const newPathPoint = (): PathPoint => ({ x: 0, y: 0, z: 0, yaw: 0, slope: 0, k: 0 })

/** Resample a closed polyline to n even steps. cols = values per point; the first two are the ground plane. */
function resampleClosed(src: ArrayLike<number>, cols: number, step: number) {
  const m = Math.floor(src.length / cols)
  const cum = new Float64Array(m + 1)
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m
    cum[i + 1] = cum[i] + Math.hypot(src[j * cols] - src[i * cols], src[j * cols + 1] - src[i * cols + 1])
  }
  const length = cum[m]
  const n = Math.max(16, Math.round(length / step))
  const out = Array.from({ length: cols }, () => new Float64Array(n))
  let i = 0
  for (let k = 0; k < n; k++) {
    const s = (k * length) / n
    while (i < m - 1 && cum[i + 1] <= s) i++
    const f = (s - cum[i]) / Math.max(1e-9, cum[i + 1] - cum[i])
    const j = (i + 1) % m
    for (let c = 0; c < cols; c++) out[c][k] = src[i * cols + c] * (1 - f) + src[j * cols + c] * f
  }
  return { out, n, length }
}

/** Measured road, metres each side of `centerline`, one value per centreline point. Without it the road is drawn ROAD_HALF wide. */
export interface TrackWidths { left: number[]; right: number[] }

/** A circuit on public roads. wall = metres from the edge of the road to the wall, at most. open: where there is more room. */
export interface StreetRoad { wall: number; open?: { from: number; to: number; side: 'L' | 'R'; wall: number }[] }
/** Metres over which a wall moves out to an opening, and back. */
const OPEN_EASE = 15

export function buildTrack(t: TrackData, widths?: TrackWidths, street?: StreetRoad): TrackModel {
  const src = widths
    ? widths.left.flatMap((l, i) => [t.centerline[i * 3], t.centerline[i * 3 + 1], t.centerline[i * 3 + 2], l, widths.right[i]])
    : t.centerline
  const r = resampleClosed(src, widths ? 5 : 3, 2)
  const n = r.n
  // Cars are placed by s = fraction of lengthM, so index space is what matters; keep the published length for it.
  const length = t.lengthM > 0 ? t.lengthM : r.length
  const step = length / n
  const xs = blurClosed(r.out[0], step, 4)
  const ys = blurClosed(r.out[1], step, 4)
  const zs = blurClosed(r.out[2], step, 28)
  const mean = (a: Float64Array) => a.reduce((p, c) => p + c, 0) / n
  const ox = mean(xs)
  const oz = mean(ys)
  const oy = zs.reduce((p, c) => Math.min(p, c), Infinity)

  const X = new Float64Array(n)
  const Y = new Float64Array(n)
  const Z = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    X[i] = xs[i] - ox
    Y[i] = zs[i] - oy
    Z[i] = -(ys[i] - oz)
  }

  // --- Crossings (Suzuka): make sure there is room to drive under, whatever the height data says.
  const bridge = new Float64Array(n)
  const lift = new Float64Array(n)
  const far = Math.round(200 / step)
  const crossings: number[] = []
  for (let i = 0; i < n; i++) {
    let best = -1
    let bd = 3
    for (let j = i + far; j < n; j++) {
      if (n - (j - i) < far) break
      const d = Math.hypot(X[i] - X[j], Z[i] - Z[j])
      if (d < bd) {
        bd = d
        best = j
      }
    }
    if (best < 0) continue
    const up = Y[i] >= Y[best] ? i : best
    const lo = up === i ? best : i
    crossings.push(up, lo)
    const need = Math.max(0, BRIDGE_CLEARANCE - (Y[up] - Y[lo]))
    const R = Math.round(260 / step)
    for (let q = -R; q <= R; q++) {
      const g = Math.exp(-0.5 * ((q * step) / 85) ** 2)
      const a = mod(up + q, n)
      const b = mod(lo + q, n)
      lift[a] = Math.max(lift[a], need * 0.6 * g)
      lift[b] = Math.min(lift[b], -need * 0.4 * g)
      if (Math.abs(q * step) < 24) bridge[a] = 1
    }
    i += Math.round(30 / step)
  }
  for (let i = 0; i < n; i++) Y[i] += lift[i]

  // --- Heading, slope, curvature.
  const raw = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = mod(i - 1, n)
    const b = (i + 1) % n
    raw[i] = Math.atan2(X[b] - X[a], Z[b] - Z[a])
  }
  const yaw = new Float64Array(n)
  yaw[0] = raw[0]
  for (let i = 1; i < n; i++) yaw[i] = yaw[i - 1] + wrapAngle(raw[i] - raw[i - 1])
  const turn = yaw[n - 1] - yaw[0] + wrapAngle(raw[0] - raw[n - 1])
  const dyaw = new Float64Array(n)
  const dY = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = mod(i - 1, n)
    const b = (i + 1) % n
    dyaw[i] = wrapAngle(raw[b] - raw[a]) / (2 * step)
    dY[i] = (Y[b] - Y[a]) / (2 * step)
  }
  const kk = blurClosed(dyaw, step, 5)
  const slope = blurClosed(dY, step, 6)
  // Blur heading with the lap's net turn taken out, so the seam is clean.
  const flat = yaw.map((v, i) => v - (turn * i) / n)
  const calm = blurClosed(flat, step, 110)
  const calmYaw = calm.map((v, i) => v + (turn * i) / n)

  // --- Pit lane.
  const pit = t.pitLane && t.pitLane.length >= 12 ? buildPit(t.pitLane, { n, step, length, X, Y, Z, yaw, ox, oz, driven: !!widths }) : null

  // --- Widths. Never wider than the inside of a corner allows, never into another part of the lap or the pit lane.
  const halfL = new Float64Array(n)
  const halfR = new Float64Array(n)
  const vL = new Float64Array(n).fill(VERGE)
  const vR = new Float64Array(n).fill(VERGE)
  const near = Math.round(50 / step)
  // On a driven road a verge may not hang over a lower stretch beside it either, except where the lap crosses itself.
  const crosses = (i: number) => crossings.some((c) => Math.abs(wrapIndex(i - c, n)) * step < 150)
  for (let i = 0; i < n; i++) {
    const inside = Math.abs(kk[i]) > 1e-4 ? 0.88 / Math.abs(kk[i]) : 1e3
    halfL[i] = Math.min(widths ? r.out[3][i] : ROAD_HALF, kk[i] > 0 ? inside : 1e3)
    halfR[i] = Math.min(widths ? r.out[4][i] : ROAD_HALF, kk[i] < 0 ? inside : 1e3)
    if (street) {
      let wl = street.wall
      let wr = street.wall
      for (const o of street.open ?? []) {
        const s = i * step
        const w = street.wall + (o.wall - street.wall) * smoothstep(o.from, o.from + OPEN_EASE, s) * smoothstep(o.to, o.to - OPEN_EASE, s)
        if (o.side === 'L') wl = Math.max(wl, w)
        else wr = Math.max(wr, w)
      }
      vL[i] = Math.min(VERGE, halfL[i] + wl)
      vR[i] = Math.min(VERGE, halfR[i] + wr)
    }
    if (kk[i] > 0) vL[i] = Math.min(vL[i], inside)
    else vR[i] = Math.min(vR[i], inside)
    const rx = -Math.cos(yaw[i])
    const rz = Math.sin(yaw[i])
    for (let j = 0; j < n; j += 3) {
      const arc = Math.abs(j - i)
      if (Math.min(arc, n - arc) < near) continue
      const dx = X[j] - X[i]
      const dz = Z[j] - Z[i]
      const d = Math.hypot(dx, dz)
      if (d > VERGE * 2 + 4 || (Math.abs(Y[j] - Y[i]) > 4.5 && (!widths || crosses(i)))) continue
      const lim = d / 2 - 0.6
      if (dx * rx + dz * rz > 0) vR[i] = Math.min(vR[i], lim)
      else vL[i] = Math.min(vL[i], lim)
    }
    if (pit) {
      for (let j = 0; j < pit.n; j++) {
        const dx = pit.x[j] - X[i]
        const dz = pit.z[j] - Z[i]
        const d = Math.hypot(dx, dz)
        if (d > VERGE + PIT_HALF + 4) continue
        const lim = d - PIT_HALF - 1.2
        // On a road that is driven, the wall may not stand in the kerb where the pit lane peels off.
        const right = dx * rx + dz * rz > 0
        const room = widths ? Math.max(lim, (right ? halfR[i] : halfL[i]) + KERB_ROOM) : lim
        if (right) vR[i] = Math.min(vR[i], room)
        else vL[i] = Math.min(vL[i], room)
      }
    }
    if (bridge[i] > 0) vL[i] = vR[i] = Math.min(vL[i], vR[i], ROAD_HALF + 1.6)
  }
  const tight = minClosed(dyaw.map((q, i) => 0.88 / Math.max(1e-6, Math.abs(q), Math.abs(kk[i]))), 3)
  // The last word: nothing reaches past the centre of the bend it is on the inside of.
  const limit = (w: number, i: number, side: 1 | -1) => (kk[i] * side < -1e-4 ? Math.min(w, tight[i]) : w)
  const settle = (v: Float64Array, half: Float64Array, side: 1 | -1) => {
    const m = blurClosed(minClosed(v, Math.round(8 / step)), step, 4)
    return Float32Array.from(m, (w, i) => limit(Math.max(w, half[i] + 0.4), i, side))
  }
  const hl = blurClosed(minClosed(halfL, 2), step, 3)
  const hr = blurClosed(minClosed(halfR, 2), step, 3)

  // --- Kerbs: on the inside of a corner, and on the outside where a car runs wide on the way out.
  const inL = new Float64Array(n)
  const inR = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const g = smoothstep(1 / 330, 1 / 130, Math.abs(kk[i]))
    if (kk[i] > 0) inL[i] = g
    else inR[i] = g
  }
  const shift = Math.round(42 / step)
  const wide = (a: Float64Array) => blurClosed(a, step, 9)
  const wl = wide(inL)
  const wr = wide(inR)
  const kerbL = new Float32Array(n)
  const kerbR = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    kerbL[i] = clamp(wl[i] * 1.5 + wr[mod(i - shift, n)] * 1.1, 0, 1)
    kerbR[i] = clamp(wr[i] * 1.5 + wl[mod(i - shift, n)] * 1.1, 0, 1)
  }

  return {
    n, step, length, ox, oy, oz, turn, yaw, calmYaw, pit,
    x: Float32Array.from(X), y: Float32Array.from(Y), z: Float32Array.from(Z),
    slope: Float32Array.from(slope), k: Float32Array.from(kk),
    halfL: Float32Array.from(hl), halfR: Float32Array.from(hr),
    vergeL: settle(vL, hl, -1), vergeR: settle(vR, hr, 1),
    kerbL, kerbR, bridge: Float32Array.from(bridge),
    ...(street && { paved: true as const }),
  }
}

/** Shortest signed way round a closed run of n samples. */
const wrapIndex = (d: number, n: number) => mod(d + n / 2, n) - n / 2

interface PitCtx {
  n: number
  step: number
  length: number
  X: Float64Array
  Y: Float64Array
  Z: Float64Array
  yaw: Float64Array
  ox: number
  oz: number
  driven: boolean
}

function buildPit(flat: number[], c: PitCtx): PitModel | null {
  const m = Math.floor(flat.length / 3)
  let px = new Float64Array(m)
  let pz = new Float64Array(m)
  for (let i = 0; i < m; i++) {
    px[i] = flat[i * 3] - c.ox
    pz[i] = -(flat[i * 3 + 1] - c.oz)
  }
  // Light smoothing with fixed ends, then even 2 m steps.
  for (let pass = 0; pass < 6; pass++) {
    const nx = px.slice()
    const nz = pz.slice()
    for (let i = 1; i < m - 1; i++) {
      nx[i] = (px[i - 1] + 2 * px[i] + px[i + 1]) / 4
      nz[i] = (pz[i - 1] + 2 * pz[i] + pz[i + 1]) / 4
    }
    px = nx
    pz = nz
  }
  const cum = new Float64Array(m)
  for (let i = 1; i < m; i++) cum[i] = cum[i - 1] + Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1])
  const total = cum[m - 1]
  if (!(total > 40 && total < 2500)) return null
  const n = Math.round(total / 2) + 1
  const step = total / (n - 1)
  const x = new Float32Array(n)
  const y = new Float32Array(n)
  const z = new Float32Array(n)
  for (let k = 0, i = 0; k < n; k++) {
    const s = k * step
    while (i < m - 2 && cum[i + 1] < s) i++
    const f = clamp((s - cum[i]) / Math.max(1e-9, cum[i + 1] - cum[i]), 0, 1)
    x[k] = px[i] + (px[i + 1] - px[i]) * f
    z[k] = pz[i] + (pz[i + 1] - pz[i]) * f
  }
  const yaw = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2)
    const b = Math.min(n - 1, i + 2)
    const h = Math.atan2(x[b] - x[a], z[b] - z[a])
    yaw[i] = i ? yaw[i - 1] + wrapAngle(h - yaw[i - 1]) : h
  }
  // Tie every pit point to the centreline: nearest point, only ever moving forwards.
  const idx = new Float64Array(n)
  const lat = new Float32Array(n)
  let at = 0
  for (let i = 0; i < n; i++) {
    let best = Infinity
    let bj = at
    const lo = i === 0 ? 0 : at
    const hi = i === 0 ? c.n - 1 : at + Math.ceil(40 / c.step)
    for (let j = lo; j <= hi; j++) {
      const q = mod(j, c.n)
      const d = (c.X[q] - x[i]) ** 2 + (c.Z[q] - z[i]) ** 2
      if (d < best) {
        best = d
        bj = j
      }
    }
    if (c.driven && i > 0 && best > 30 * 30) {
      // The lane cuts inside a hairpin: the road it is heading for is further round than the search above can see.
      const ahead = at + Math.ceil(500 / c.step)
      let bd = best * 0.6
      for (let j = hi + 1; j <= ahead; j++) {
        const q = mod(j, c.n)
        const d = (c.X[q] - x[i]) ** 2 + (c.Z[q] - z[i]) ** 2
        if (d < bd) {
          bd = d
          bj = j
        }
      }
    }
    at = bj
    idx[i] = bj
    const q = mod(bj, c.n)
    lat[i] = (x[i] - c.X[q]) * -Math.cos(c.yaw[q]) + (z[i] - c.Z[q]) * Math.sin(c.yaw[q])
    y[i] = c.Y[q] + PIT_LIFT
  }
  if (c.driven) {
    // Squeezed between two stretches of road (Monaco), the lane goes under the lower one's edge, never over it.
    const low = Float64Array.from(y)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < c.n; j++) {
        if (Math.abs(wrapIndex(j - idx[i], c.n)) * c.step < 60 || c.Y[j] - 0.4 >= low[i]) continue
        if ((c.X[j] - x[i]) ** 2 + (c.Z[j] - z[i]) ** 2 < 16 * 16) low[i] = c.Y[j] - 0.4
      }
    // Ramps, not steps.
    const ramp = 0.12 * step
    for (let i = 1; i < n; i++) low[i] = Math.min(low[i], low[i - 1] + ramp)
    for (let i = n - 2; i >= 0; i--) low[i] = Math.min(low[i], low[i + 1] + ramp)
    y.set(low)
  }
  const span = (idx[n - 1] - idx[0]) * c.step
  if (span < 40) return null
  const steps = Math.max(2, Math.round(span / 4))
  const map = new Float32Array(steps + 1)
  for (let k = 0, i = 0; k <= steps; k++) {
    const want = idx[0] + ((idx[n - 1] - idx[0]) * k) / steps
    while (i < n - 2 && idx[i + 1] < want) i++
    map[k] = i + clamp((want - idx[i]) / Math.max(1e-6, idx[i + 1] - idx[i]), 0, 1)
  }
  let sum = 0
  for (let i = 0; i < n; i++) sum += lat[i]
  return { n, step, x, y, z, yaw, lat, side: sum >= 0 ? 1 : -1, sIn: mod(idx[0], c.n) * c.step, span, map }
}

/** Point on the centreline at s metres (any real number; laps wrap). Yaw keeps growing lap after lap, so it can be blended. */
export function samplePath(m: TrackModel, s: number, out: PathPoint): PathPoint {
  const u = s / m.step
  const fl = Math.floor(u)
  const f = u - fl
  const lap = Math.floor(fl / m.n)
  const i = fl - lap * m.n
  const j = i + 1 === m.n ? 0 : i + 1
  const h = i === 0 ? m.n - 1 : i - 1
  const q = j + 1 === m.n ? 0 : j + 1
  out.x = cubic(m.x[h], m.x[i], m.x[j], m.x[q], f)
  out.y = cubic(m.y[h], m.y[i], m.y[j], m.y[q], f)
  out.z = cubic(m.z[h], m.z[i], m.z[j], m.z[q], f)
  const y1 = m.yaw[j] + (j === 0 ? m.turn : 0)
  out.yaw = m.yaw[i] + (y1 - m.yaw[i]) * f + lap * m.turn
  out.slope = m.slope[i] + (m.slope[j] - m.slope[i]) * f
  out.k = m.k[i] + (m.k[j] - m.k[i]) * f
  return out
}

/** Interpolate a per-sample closed array at s metres. */
export function sampleArray(m: TrackModel, a: ArrayLike<number>, s: number): number {
  const u = mod(s / m.step, m.n)
  const i = Math.min(m.n - 1, Math.floor(u))
  const j = i + 1 === m.n ? 0 : i + 1
  return a[i] + (a[j] - a[i]) * (u - i)
}

export function calmYawAt(m: TrackModel, s: number): number {
  const u = s / m.step
  const fl = Math.floor(u)
  const lap = Math.floor(fl / m.n)
  const i = fl - lap * m.n
  const j = i + 1 === m.n ? 0 : i + 1
  const b = m.calmYaw[j] + (j === 0 ? m.turn : 0)
  return m.calmYaw[i] + (b - m.calmYaw[i]) * (u - fl) + lap * m.turn
}

/** Catmull-Rom: position with a continuous tangent, so 2 m samples do not show as facets at speed. */
function cubic(a: number, b: number, c: number, d: number, f: number) {
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}

/** Where the pit lane is beside centreline distance s. Returns false when s is outside the lane. */
export function samplePit(m: TrackModel, s: number, out: PathPoint): boolean {
  const p = m.pit
  if (!p) return false
  let ds = mod(s - p.sIn, m.length)
  let ok = true
  if (ds > p.span) {
    // Clamp to the nearer end, so a car flagged slightly early or late still has a place to be.
    ds = ds - p.span < m.length - ds ? p.span : 0
    ok = false
  }
  const u = (ds / p.span) * (p.map.length - 1)
  const a = Math.min(p.map.length - 2, Math.floor(u))
  const w = p.map[a] + (p.map[a + 1] - p.map[a]) * (u - a)
  const i = Math.min(p.n - 2, Math.floor(w))
  const f = w - i
  out.x = p.x[i] + (p.x[i + 1] - p.x[i]) * f
  out.y = p.y[i] + (p.y[i + 1] - p.y[i]) * f
  out.z = p.z[i] + (p.z[i + 1] - p.z[i]) * f
  out.yaw = p.yaw[i] + (p.yaw[i + 1] - p.yaw[i]) * f
  out.slope = (p.y[i + 1] - p.y[i]) / p.step
  out.k = (p.yaw[i + 1] - p.yaw[i]) / p.step
  return ok
}
