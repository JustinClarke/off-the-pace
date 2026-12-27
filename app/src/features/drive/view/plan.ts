// Where everything beside the road stands. Numbers only, so a test can hold every piece against every track: nothing on the
// road or the pit lane, nothing over it, and nothing across the view from one part of a corner to the next.
import { clamp, mod, smoothstep } from '../../replay/onboard/math'
import { APRON, PIT_HALF, newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import type { Identity } from './identity'
import type { LineModel } from './line'

const CELL = 16
const REACH = 64
const SIGHT = 7

export function randomFrom(seed: number) {
  let q = (Math.abs(Math.floor(seed)) % 2147483646) + 1
  return () => (q = (q * 16807) % 2147483647) / 2147483647
}

/** A number from the name of a race: the same world every time it is driven, a different one for each. */
export const seedOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1000003, 7)

/** Smooth 0..1 noise over the ground. */
export function patchy(x: number, z: number): number {
  const h = (a: number, b: number) => {
    const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
    return v - Math.floor(v)
  }
  const i = Math.floor(x)
  const j = Math.floor(z)
  const u = smoothstep(0, 1, x - i)
  const v = smoothstep(0, 1, z - j)
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v
}

export class Clearance {
  private readonly cells = new Map<number, number[]>()
  private readonly pits = new Map<number, number[]>()
  private readonly seen = new Set<number>()

  constructor(private readonly m: TrackModel) {
    const put = (map: Map<number, number[]>, x: number, z: number, i: number) => {
      const k = key(Math.floor(x / CELL), Math.floor(z / CELL))
      const l = map.get(k)
      if (l) l.push(i)
      else map.set(k, [i])
    }
    for (let i = 0; i < m.n; i++) put(this.cells, m.x[i], m.z[i], i)
    if (m.pit) for (let i = 0; i < m.pit.n; i++) put(this.pits, m.pit.x[i], m.pit.z[i], i)
    // Straight lines from each place on the road to where the driver there needs to look.
    const jump = Math.max(1, Math.round(6 / m.step))
    for (let i = 0; i < m.n; i += jump)
      for (let d = 30; d <= 210; d += 30) {
        const j = (i + Math.round(d / m.step)) % m.n
        const dx = m.x[j] - m.x[i]
        const dz = m.z[j] - m.z[i]
        const parts = Math.ceil(Math.hypot(dx, dz) / (SIGHT * 0.7))
        for (let q = 0; q <= parts; q++) this.seen.add(key(Math.floor((m.x[i] + (dx * q) / parts) / SIGHT), Math.floor((m.z[i] + (dz * q) / parts) / SIGHT)))
      }
  }

  /** Metres outside every wall and the pit buildings; negative = inside one. `skip` leaves out the lap within 40 m of that s. */
  room(x: number, z: number, skip = -1): number {
    const { m } = this
    let best = REACH
    const a = Math.floor(x / CELL)
    const b = Math.floor(z / CELL)
    const R = Math.ceil(REACH / CELL)
    for (let i = a - R; i <= a + R; i++)
      for (let j = b - R; j <= b + R; j++) {
        const k = key(i, j)
        for (const q of this.cells.get(k) ?? []) {
          if (skip >= 0 && Math.abs(mod(q * m.step - skip + m.length / 2, m.length) - m.length / 2) < 40) continue
          const dx = x - m.x[q]
          const dz = z - m.z[q]
          const right = -dx * Math.cos(m.yaw[q]) + dz * Math.sin(m.yaw[q]) > 0
          best = Math.min(best, Math.hypot(dx, dz) - (right ? m.vergeR[q] : m.vergeL[q]))
        }
        const p = m.pit
        if (p) for (const q of this.pits.get(k) ?? []) {
          const dx = x - p.x[q]
          const dz = z - p.z[q]
          const right = -dx * Math.cos(p.yaw[q]) + dz * Math.sin(p.yaw[q])
          best = Math.min(best, Math.hypot(dx, dz) - (right * p.side > 0 ? PIT_HALF + 16 : PIT_HALF + APRON))
        }
      }
    return best
  }

  /** Is this spot between a driver and the road ahead? */
  inView(x: number, z: number): boolean {
    const a = Math.floor(x / SIGHT)
    const b = Math.floor(z / SIGHT)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (this.seen.has(key(a + i, b + j))) return true
    return false
  }
}
const key = (a: number, b: number) => (a + 5000) * 10007 + b + 5000

/** Something standing at x, z, facing yaw, its foot at y. s = the metre of the lap it belongs to. */
export interface Placed { x: number; y: number; z: number; yaw: number; s: number; lat: number }
export interface Tree { x: number; y: number; z: number; h: number; kind: number; tint: number }
export interface WorldPlan {
  /** The circuit's own look, if it has one. */
  identity: Identity | null
  clear: Clearance
  masts: Placed[]
  stands: Placed[]
  posts: Placed[]
  trees: Tree[]
  /** Per track sample: is there a tall fence on the left, on the right? */
  fenceL: Uint8Array
  fenceR: Uint8Array
  gravelL: Float32Array
  gravelR: Float32Array
}

/** Half length along the road and depth away from it, metres. */
export const STAND = { half: 10, deep: 13 }
export const MAST_H = 24
export const TREE_KINDS = 4
const MOST_TREES = 7000

export function planWorld(m: TrackModel, line: LineModel, seed: number, heightAt: (x: number, z: number) => number, identity: Identity | null = null): WorldPlan {
  const clear = new Clearance(m)
  const rnd = randomFrom(seed)
  const p = newPathPoint()
  const at = (s: number, side: number, past: number, turn = 0): Placed => {
    samplePath(m, s, p)
    const lat = side * (sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s) + past)
    const x = p.x - Math.cos(p.yaw) * lat
    const z = p.z + Math.sin(p.yaw) * lat
    return { x, y: Math.min(heightAt(x, z), p.y), z, yaw: p.yaw + turn, s: mod(s, m.length), lat }
  }

  const masts: Placed[] = []
  let side = 1
  // A circuit lit by the sun, or by street lamps, has no floodlights.
  for (let s = 30; identity?.lamps?.kind !== 'street' && s < m.length - 25; s += 54) {
    side = -side
    for (const q of [side, -side]) {
      const c = at(s, q, 4)
      if (clear.room(c.x, c.z) < 2.5) continue
      masts.push(c)
      break
    }
  }

  // Stands: along the start, then on the outside of the hardest stops, where a crowd would want to be.
  const stands: Placed[] = []
  const stand = (s: number, q: number) => {
    const c = at(s, q, 5)
    const ax = Math.sin(c.yaw)
    const az = Math.cos(c.yaw)
    const ox = -Math.cos(c.yaw) * q
    const oz = Math.sin(c.yaw) * q
    for (const u of [-STAND.half, 0, STAND.half])
      for (const v of [0, STAND.deep / 2, STAND.deep]) {
        const x = c.x + ax * u + ox * v
        const z = c.z + az * u + oz * v
        if (clear.room(x, z) < 2.5 || clear.inView(x, z)) return
      }
    for (const o of stands) if (Math.hypot(o.x - c.x, o.z - c.z) < STAND.half * 2 + 0.2) return
    for (const o of masts) {
      const u = Math.abs((o.x - c.x) * ax + (o.z - c.z) * az)
      const v = (o.x - c.x) * ox + (o.z - c.z) * oz
      if (u < STAND.half + 0.6 && v > -0.6 && v < STAND.deep + 1) return
    }
    stands.push(c)
  }
  const auto = !identity || identity.stands === 'auto'
  const away = m.pit ? -m.pit.side : 1
  for (let s = -250; auto && s < 260; s += 20.6) stand(s, away)
  for (const z of auto ? [...line.zones].sort((a, b) => b.drop - a.drop).slice(0, 9) : []) {
    const q = z.k > 0 ? 1 : -1
    for (let s = z.turnIn - 70; s < z.turnIn + 130; s += 20.6) stand(s, q)
  }

  const taken = (x: number, z: number, r: number) =>
    stands.some((o) => Math.hypot(o.x - x, o.z - z) < 19 + r) || masts.some((o) => Math.hypot(o.x - x, o.z - z) < 1.5 + r)

  const posts: Placed[] = []
  for (let s = 180; s < m.length - 60; s += 310) {
    for (let t = 0; t < 8; t++) {
      const c = at(s + t * 14, (t + posts.length) % 2 ? 1 : -1, 3.4)
      if (clear.room(c.x, c.z) < 2.4 || clear.inView(c.x, c.z) || taken(c.x, c.z, 2)) continue
      posts.push(c)
      break
    }
  }

  const trees: Tree[] = []
  const tree = (x: number, z: number, tall: number) => {
    const h = tall * (0.75 + 0.5 * rnd())
    const kind = Math.min(TREE_KINDS - 1, Math.floor(patchy(x / 190 + seed, z / 190) * 1.25 * TREE_KINDS * (0.7 + 0.6 * rnd())))
    // Half the width of the widest kind, and a little more.
    const r = h * 0.42
    if (clear.room(x, z) < r + 2 || clear.inView(x, z) || taken(x, z, r)) return
    trees.push({ x, y: heightAt(x, z) - 0.4, z, h, kind, tint: rnd() })
  }
  // Lines of trees that follow the road, broken by gaps that let the sky and the next stretch through.
  const woods = !identity || identity.woods
  for (let s = 0; woods && s < m.length; s += 5.5)
    for (const q of [-1, 1]) {
      if (patchy(s / 95 + seed, q * 7.7) < 0.40) continue
      for (const [past, tall] of [[9, 6.5], [17, 10], [27, 13]]) {
        if (rnd() < 0.25) continue
        const c = at(s + rnd() * 5, q, past + rnd() * 7)
        tree(c.x, c.z, tall)
      }
    }
  // And woods over the rest of the ground.
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (let i = 0; i < m.n; i++) {
    x0 = Math.min(x0, m.x[i]); x1 = Math.max(x1, m.x[i]); z0 = Math.min(z0, m.z[i]); z1 = Math.max(z1, m.z[i])
  }
  const spread = Math.max(13, Math.sqrt(((x1 - x0 + 900) * (z1 - z0 + 900)) / 16000))
  for (let x = x0 - 450; woods && x < x1 + 450; x += spread)
    for (let z = z0 - 450; z < z1 + 450; z += spread) {
      if (trees.length >= MOST_TREES) break
      const wood = patchy(x / 150 + seed * 1.3, z / 150) * 0.7 + patchy(x / 47, z / 47 + seed) * 0.3
      if (wood > 0.52 + 0.1 * rnd()) tree(x + rnd() * spread, z + rnd() * spread, 13)
    }

  // Tall fences where a car could leave fast and people stand behind: outside the bends, and along the start.
  // All round a street circuit, stopping 3 m short of a tunnel's mouths.
  const all = identity?.fence === 'all'
  const under = (s: number) => identity?.tunnels?.some((t) => s > t.from - 3 && s < t.to + 3) ?? false
  /**
   * Would a fence on this wall stand inside another stretch's walls, or on the pit lane, at about the same height? Where
   * one road runs high above another, each keeps its own.
   */
  const inAnotherRoad = (i: number, q: 1 | -1) => {
    const lat = q * (q < 0 ? m.vergeL[i] : m.vergeR[i])
    const x = m.x[i] - Math.cos(m.yaw[i]) * lat
    const z = m.z[i] + Math.sin(m.yaw[i]) * lat
    const skip = Math.round(40 / m.step)
    for (let j = 0; j < m.n; j++) {
      const apart = Math.abs(j - i)
      if (Math.min(apart, m.n - apart) <= skip || Math.abs(m.y[j] - m.y[i]) > 5) continue
      const dx = x - m.x[j]
      const dz = z - m.z[j]
      const right = -dx * Math.cos(m.yaw[j]) + dz * Math.sin(m.yaw[j]) > 0
      if (Math.hypot(dx, dz) < (right ? m.vergeR[j] : m.vergeL[j]) - 0.3) return true
    }
    const p = m.pit
    if (p) for (let j = 0; j < p.n; j++) if (Math.abs(p.y[j] - m.y[i]) < 5 && Math.hypot(x - p.x[j], z - p.z[j]) < PIT_HALF - 2) return true
    return false
  }

  const fence = (q: 1 | -1) => {
    const on = new Uint8Array(m.n)
    for (let i = 0; i < m.n; i++) {
      const s = i * m.step
      if (all) {
        if (!under(s) && !(m.bridge[i] > 0) && !inAnotherRoad(i, q)) on[i] = 1
        continue
      }
      const start = Math.min(s, m.length - s) < 330
      const outside = m.k[i] * q > 1 / 700
      const inside = m.k[i] * q < -1 / 900
      if (!(start || outside || patchy(s / 120 + seed, q * 3.1) > 0.62) || inside) continue
      const c = at(s, q, 0)
      if (m.bridge[i] > 0 || clear.room(c.x, c.z, s) < 1.5) continue
      on[i] = 1
    }
    // No scraps: a run shorter than 24 m is not worth looking at.
    const least = Math.round(24 / m.step)
    for (let i = 0; i < m.n; ) {
      let e = i
      while (e < m.n && on[e] === on[i]) e++
      if (on[i] && e - i < least) on.fill(0, i, e)
      i = e
    }
    return on
  }

  const gravel = (q: 1 | -1) => {
    const g = new Float32Array(m.n)
    for (const b of identity && !identity.gravel ? [] : line.bends) {
      if (b.grade < 2 || Math.sign(b.k) !== q) continue
      for (let d = -25; d < 110; d += m.step) {
        const i = Math.round(mod(b.turnIn + d, m.length) / m.step) % m.n
        g[i] = Math.max(g[i], smoothstep(-25, 0, d) * smoothstep(110, 80, d))
      }
    }
    return g
  }
  return { identity, clear, masts, stands, posts, trees, fenceL: fence(-1), fenceR: fence(1), gravelL: gravel(-1), gravelR: gravel(1) }
}

/** 0..1 at each track sample: how much floodlight falls on the road there. */
export function lampLight(m: TrackModel, masts: Placed[]): Float32Array {
  const out = new Float32Array(m.n)
  const R = Math.round(46 / m.step)
  for (const l of masts) {
    const c = Math.round(l.s / m.step)
    for (let q = -R; q <= R; q++) out[mod(c + q, m.n)] += Math.exp(-(((q * m.step) / 15) ** 2))
  }
  for (let i = 0; i < m.n; i++) out[i] = clamp(out[i], 0, 1)
  return out
}
