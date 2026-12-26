// The line the coach asks for: the least bent way round that keeps clear of both edges. No three.js, runs once per road.
import { blurClosed, clamp, mod, wrapAngle } from '../../replay/onboard/math'
import type { TrackModel } from '../../replay/onboard/track'

export interface CoachLine {
  /** Metres right of the centreline, per track sample. */
  lat: Float64Array
  /** 1 / radius of the line, + = left, and metres to the next sample along it. */
  k: Float64Array
  len: Float64Array
}

export function coachLine(m: TrackModel, margin: number): CoachLine {
  const { n } = m
  const lat = leastBent(m, margin)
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
  const k = blurClosed(way.map((_, i) => wrapAngle(way[(i + 1) % n] - way[mod(i - 1, n)]) / (len[i] + len[mod(i - 1, n)])), m.step, 6)
  return { lat, k, len }
}

/** Relaxation, coarse nodes first: each node moves to where the squares of its own bend and its neighbours' add up to least. */
function leastBent(m: TrackModel, margin: number): Float64Array {
  let lat = new Float64Array(1)
  for (const size of [32, 16, 8]) {
    const n = Math.max(8, Math.round(m.length / size))
    const g = m.length / n
    const make = () => new Float64Array(n)
    const [lo, hi, next, nx, nz, px, pz] = [make(), make(), make(), make(), make(), make(), make()]
    const [ux, uz, ra, rb, w] = [make(), make(), make(), make(), make()]
    const old = lat.length
    for (let i = 0; i < n; i++) {
      const j = Math.round((i / n) * m.n) % m.n
      const l = margin - m.halfL[j]
      const r = m.halfR[j] - margin
      // Too narrow for the margin: the middle of what there is.
      lo[i] = l < r ? l : (l + r) / 2
      hi[i] = l < r ? r : (l + r) / 2
      nx[i] = -Math.cos(m.yaw[j])
      nz[i] = Math.sin(m.yaw[j])
      const u = (i / n) * old
      const a = Math.floor(u)
      next[i] = clamp(lat[a] + (lat[(a + 1) % old] - lat[a]) * (u - a), lo[i], hi[i])
      px[i] = m.x[j] + nx[i] * next[i]
      pz[i] = m.z[j] + nz[i] * next[i]
    }
    lat = next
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
  const nodes = lat
  return blurClosed(Float64Array.from({ length: m.n }, (_, i) => {
    const u = (i / m.n) * nodes.length
    const a = Math.floor(u)
    return nodes[a] + (nodes[(a + 1) % nodes.length] - nodes[a]) * (u - a)
  }), m.step, 4)
}
