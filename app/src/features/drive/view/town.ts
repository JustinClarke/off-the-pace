// A town in boxes: fronts behind the wall, houses up the hill, low ones on the flat. One instanced box with a parapet; the
// fronts are drawn by the shader at a true scale (3.1 m floors, 3.4 m bays) and fade to one colour before they can shimmer.
// Where each stands is numbers only, so a test can hold every one against the walls and the boards.
import * as THREE from 'three'
import { mod, wrapAngle } from '../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import { NOISE_GLSL, type DuskUniforms } from './dusk'
import type { FrontKind, Identity, Span } from './identity'
import type { LineModel } from './line'
import { randomFrom, Clearance } from './plan'
import { planBrakeBoards, planCornerBoards } from './signs'
import type { Shore } from './water'

/** x, z: the middle of its front at `bottom`. yaw turns local +Z away from the front. base = height of the street. */
export interface Block {
  x: number
  z: number
  yaw: number
  wide: number
  high: number
  deep: number
  bottom: number
  base: number
  tone: number
  kind: FrontKind
  awning: number
  seed: number
  where: 'front' | 'top' | 'hill' | 'low' | 'roof'
  s: number
}

export const within = (s: number, q: { from: number; to: number }) => (q.from <= q.to ? s >= q.from && s < q.to : s >= q.from || s < q.to)

/** A point of the block: across -0.5..0.5 of its width, back 0..1 of its depth. */
export function blockAt(b: Block, across: number, back: number): [number, number] {
  const lx = across * b.wide
  const lz = back * b.deep
  return [b.x + lx * Math.cos(b.yaw) + lz * Math.sin(b.yaw), b.z - lx * Math.sin(b.yaw) + lz * Math.cos(b.yaw)]
}

/** From an eye to a board, in the air: does this block stand in the way? */
export function hides(b: Block, a: readonly number[], to: readonly number[]): boolean {
  // Most blocks are nowhere near the line of the look.
  const ex = to[0] - a[0]
  const ez = to[2] - a[2]
  const k = Math.max(0, Math.min(1, ((b.x - a[0]) * ex + (b.z - a[2]) * ez) / (ex * ex + ez * ez || 1)))
  const off = (a[0] + ex * k - b.x) ** 2 + (a[2] + ez * k - b.z) ** 2
  const reach = b.wide / 2 + b.deep + 1
  if (off > reach * reach) return false
  const cs = Math.cos(b.yaw)
  const sn = Math.sin(b.yaw)
  const px = (a[0] - b.x) * cs - (a[2] - b.z) * sn
  const pz = (a[0] - b.x) * sn + (a[2] - b.z) * cs
  const dx = ex * cs - ez * sn
  const dz = ex * sn + ez * cs
  let t0 = 0
  let t1 = 1
  const half = b.wide / 2 + 0.4
  if (Math.abs(dx) < 1e-6) {
    if (Math.abs(px) > half) return false
  } else {
    const u = (-half - px) / dx
    const v = (half - px) / dx
    t0 = Math.max(t0, Math.min(u, v))
    t1 = Math.min(t1, Math.max(u, v))
  }
  if (Math.abs(dz) < 1e-6) {
    if (pz < -0.4 || pz > b.deep + 0.4) return false
  } else {
    const u = (-0.4 - pz) / dz
    const v = (b.deep + 0.4 - pz) / dz
    t0 = Math.max(t0, Math.min(u, v))
    t1 = Math.min(t1, Math.max(u, v))
  }
  if (t0 > t1) return false
  const y0 = a[1] + (to[1] - a[1]) * t0
  const y1 = a[1] + (to[1] - a[1]) * t1
  return Math.max(y0, y1) > b.bottom && Math.min(y0, y1) < b.bottom + b.high + 0.5
}

export interface Sight { eye: [number, number, number]; board: [number, number, number]; name: string }

/** Every view of a board that has to stay clear: brake boards from 120 m, corner boards from 60 m before the turn-in. */
export function sightLines(m: TrackModel, line: LineModel, look?: Identity['boards']): Sight[] {
  const out: Sight[] = []
  const p = newPathPoint()
  const at = (s: number, lat: number, up: number): [number, number, number] => {
    samplePath(m, s, p)
    return [p.x - Math.cos(p.yaw) * lat, p.y + up, p.z + Math.sin(p.yaw) * lat]
  }
  const eye = (s: number) => at(s, sampleArray(m, line.lat, s), 1.2)
  const past = (s: number, side: number, q: number) => side * (sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s) + q)
  // The middle of each board and both its ends: half a distance board is no use.
  for (const b of planBrakeBoards(m, line)) {
    const wide = look?.brake[0] ?? 2
    for (const end of [-0.5, 0, 0.5]) {
      const board = at(b.s, past(b.s, b.side, (look?.brakePast ?? 0) + end * wide), (look?.brakeFoot ?? 0.8) + 0.7)
      // From the racing line, and from the middle of the road for a car that is not on it.
      for (let d = 120; d > 15; d -= 15)
        for (const from of [eye(b.s - d), at(b.s - d, 0, 1.2)]) out.push({ eye: from, board, name: `${b.metres} board at ${Math.round(b.s)} from ${d} m` })
    }
  }
  planCornerBoards(m, line).forEach(({ s, side }, i) => {
    const small = look?.small && s > look.small.from && s < look.small.to ? look.small : null
    const wide = small?.size[0] ?? look?.corner[0] ?? 6
    for (const end of [-0.5, 0, 0.5]) {
      const board = at(s, past(s, side, (small?.past ?? look?.cornerPast ?? 0.9) + end * wide), (look?.cornerFoot ?? 1.85) + 1)
      const turnIn = line.bends[i].turnIn
      for (let d = 60; d >= 0; d -= 12) out.push({ eye: eye(turnIn - d), board, name: `corner ${line.bends[i].text} from ${d} m before` })
    }
  })
  return out
}

/** Where every block stands. */
export function planTown(m: TrackModel, line: LineModel, id: Identity, clear: Clearance, heightAt: (x: number, z: number) => number, shore: Shore | null, seed: number, taken: Block[] = []): Block[] {
  const town = id.town
  if (!town) return []
  const rnd = randomFrom(seed + 77)
  const out: Block[] = []
  const p = newPathPoint()
  const q = newPathPoint()
  const L = m.length
  const sights = sightLines(m, line, id.boards)
  const boards = [...planBrakeBoards(m, line), ...planCornerBoards(m, line)]
  const tones = town.palette.length

  let topRoad = -Infinity
  for (let i = 0; i < m.n; i++) topRoad = Math.max(topRoad, m.y[i])
  /** No roof may stand between a higher road and the view from it. */
  const ceiling = (b: Block) => {
    let most = Infinity
    if (b.base + 4 >= topRoad) return most
    for (const across of [-0.5, 0, 0.5])
      for (const back of [0, 1]) {
        const [x, z] = blockAt(b, across, back)
        // Another stretch, not this one going on uphill.
        for (let i = 0; i < m.n; i += 4) if (m.y[i] > b.base + 4 && Math.abs(mod(i * m.step - b.s + L / 2, L) - L / 2) > 110 && Math.abs(m.x[i] - x) < 45 && Math.abs(m.z[i] - z) < 45 && Math.hypot(m.x[i] - x, m.z[i] - z) < 45) most = Math.min(most, m.y[i] - 1)
      }
    return most
  }
  /** Outside every wall and pit building, by a metre, all round. */
  const free = (b: Block, room: number) => {
    const n = Math.max(2, Math.ceil(b.wide / 5))
    for (let i = 0; i <= n; i++)
      for (const back of [0, 0.5, 1]) {
        const [x, z] = blockAt(b, i / n - 0.5, back)
        if (clear.room(x, z) < room) return false
      }
    return true
  }
  const settle = (b: Block) => {
    let low = b.base
    for (const across of [-0.5, 0, 0.5])
      for (const back of [0, 0.5, 1]) {
        const [x, z] = blockAt(b, across, back)
        low = Math.min(low, heightAt(x, z))
      }
    b.bottom = low - 1
  }
  // Where the sea has to be seen, and where something of its own already stands.
  const views = (id.openViews ?? []).map((v) => {
    samplePath(m, v.s, p)
    return { x: p.x, z: p.z, yaw: p.yaw, half: v.half }
  })
  const barred = (b: Block) => views.some((v) =>
    [-0.5, -0.25, 0, 0.25, 0.5].some((a) => [0, 1].some((back) => {
      const [x, z] = blockAt(b, a, back)
      const d = Math.hypot(x - v.x, z - v.z)
      return d > 20 && d < 900 && Math.abs(wrapAngle(Math.atan2(x - v.x, z - v.z) - v.yaw)) < v.half
    })))
  const unseen = (b: Block) => sights.every((v) => !hides(b, v.eye, v.board)) && !barred(b) && !taken.some((o) => overlap(o, b))

  for (const row of town.rows) {
    const side = row.side === 'L' ? -1 : 1
    const span = mod(row.to - row.from, L)
    for (let d = 0; d < span - 7; ) {
      const want = Math.min(16 + rnd() * 10, span - d + 3)
      const gap = rnd() < 0.55 ? rnd() * 0.6 : 1 + rnd() * 2
      const tall = row.low + rnd() * (row.high - row.low)
      const tone = Math.floor(rnd() * tones)
      const bseed = rnd()
      const kindPick = rnd()
      const awn = rnd()
      let placed: Block | null = null
      let wide = want
      // Shorter, then further back, then shallower, until it fits.
      fit: for (const [w, extra, deep] of [[want, 0, row.deep], [13, 0, row.deep], [want, 3, row.deep], [10, 0, 8], [13, 4, 8], [8, 1, 6], [9, 7, 9]]) {
        wide = Math.min(w, want)
        const s = mod(row.from + d + wide / 2, L)
        let past = row.past + extra
        // Well back beside a board and for the stretch before it, or its end hides the far half.
        const by = (o: { s: number }) => mod(o.s - s + L / 2, L) - L / 2
        if (boards.some((o) => o.side === side && by(o) > -8 - wide / 2 && by(o) < 30 + wide / 2)) past = Math.max(past, 4.5 + extra)
        for (const k of id.keepClear ?? []) if (k.side === row.side && (within(s, k) || within(mod(s - wide / 2, L), k) || within(mod(s + wide / 2, L), k))) past = Math.max(past, k.past + extra)
        samplePath(m, s, p)
        const verge = side < 0 ? m.vergeL : m.vergeR
        // Outside the widest the wall is along its length.
        let reach = 0
        for (let e = -wide / 2; e <= wide / 2; e += 3) {
          samplePath(m, s + e, q)
          const off = -(q.x - p.x) * Math.cos(p.yaw) + (q.z - p.z) * Math.sin(p.yaw)
          reach = Math.max(reach, off * side + sampleArray(m, verge, s + e))
        }
        const lat = side * (reach + past)
        const b: Block = {
          x: p.x - Math.cos(p.yaw) * lat, z: p.z + Math.sin(p.yaw) * lat, yaw: p.yaw - (side * Math.PI) / 2,
          wide, high: 0, deep, bottom: p.y - 1, base: p.y, tone: row.kind === 4 || row.kind === 2 ? 3 % tones : row.awning ? tone % 2 : tone,
          kind: row.kind ?? (kindPick < 0.62 ? 0 : 1), awning: row.awning && awn < 0.45 ? 1 : 0, seed: bseed, where: 'front', s,
        }
        if (!free(b, 1)) continue
        let top = Math.min(p.y + tall, ceiling(b))
        const h = town.highest
        if (h && h.side === row.side) for (const e of [-wide / 2, 0, wide / 2]) top = Math.min(top, p.y + limitAt(h.at, mod(s + e, L)))
        if (top - p.y < 4.5) continue
        settle(b)
        b.high = top - b.bottom
        if (!unseen(b)) continue
        placed = b
        break fit
      }
      if (!placed) {
        d += 5
        continue
      }
      out.push(placed)
      d += wide + gap
      // A set-back storey or two on some, so the skyline is not one line.
      const top = placed.bottom + placed.high
      if (kindPick > 0.55 && top - placed.base > 12 && placed.kind !== 4) {
        const [x, z] = blockAt(placed, (awn - 0.5) * 0.25, 0.18)
        const up = 3.1 * (1 + Math.round(bseed * 1.4))
        const b: Block = { ...placed, x, z, wide: placed.wide * (0.45 + 0.25 * awn), deep: placed.deep * 0.6, bottom: top, base: top, high: up, awning: 0, kind: 1, where: 'top' }
        const h = town.highest
        const tallest = Math.min(ceiling({ ...placed }), h && h.side === row.side ? placed.base + limitAt(h.at, placed.s) : Infinity)
        if (top + up <= tallest && unseen(b)) out.push(b)
      }
    }
  }

  // Low houses in the gaps, close behind the wall; where there is no room for a house, a planted wall.
  for (const f of town.fill ?? []) {
    const side = f.side === 'L' ? -1 : 1
    const span = mod(f.to - f.from, L)
    for (let d = 4; d < span; ) {
      const wide = 7 + rnd() * 6
      const tall = f.low + rnd() * (f.high - f.low)
      const tone = Math.floor(rnd() * tones)
      const bseed = rnd()
      const s = mod(f.from + d, L)
      samplePath(m, s, p)
      let reach = 0
      for (let e = -wide / 2; e <= wide / 2; e += 2) {
        samplePath(m, s + e, q)
        reach = Math.max(reach, (-(q.x - p.x) * Math.cos(p.yaw) + (q.z - p.z) * Math.sin(p.yaw)) * side + sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s + e))
      }
      let made = false
      for (const [past, deep, high, kind] of [[f.past, 8, tall, bseed < 0.5 ? 0 : 1], [f.past + 3, 7, tall, 1], [f.past + 9, 8, tall + 2, 1], [1.2, 0.6, 2.4, 5], [4, 0.6, 3, 5]] as const) {
        const lat = side * (reach + past)
        const b: Block = {
          x: p.x - Math.cos(p.yaw) * lat, z: p.z + Math.sin(p.yaw) * lat, yaw: p.yaw - (side * Math.PI) / 2,
          wide, high: 0, deep, bottom: 0, base: p.y, tone, kind, awning: 0, seed: bseed, where: 'front', s,
        }
        if (!free(b, 0.6) || out.some((o) => overlap(o, b))) continue
        if (shore && [-0.5, 0.5].some((a) => [0, 1].some((v) => shore.near(...blockAt(b, a, v), 1)))) continue
        const top = Math.min(p.y + high, ceiling(b))
        settle(b)
        b.high = top - b.bottom
        if (top - p.y < 2 || !unseen(b)) continue
        out.push(b)
        made = true
        break
      }
      d += made ? wide + rnd() * 0.5 : 4
    }
  }

  // The far shore, and the top of the rock.
  for (const c of town.clusters ?? []) {
    for (let tries = 0, made = 0; made < c.count && tries < c.count * 30; tries++) {
      const u = rnd() * 2 - 1
      const v = rnd() * 2 - 1
      if (u * u + v * v > 1) continue
      const x = c.x + u * c.rx * Math.cos(c.turn) - v * c.rz * Math.sin(c.turn)
      const z = c.z + u * c.rx * Math.sin(c.turn) + v * c.rz * Math.cos(c.turn)
      const wide = 9 + rnd() * 9
      const b: Block = {
        x, z, yaw: -c.turn + (rnd() - 0.5) * 0.3, wide, high: 0, deep: 8 + rnd() * 6, bottom: 0, base: heightAt(x, z), tone: Math.floor(rnd() * tones),
        kind: rnd() < 0.3 ? 0 : 1, awning: 0, seed: rnd(), where: 'hill', s: 0,
      }
      const tall = c.low + rnd() * (c.high - c.low)
      const [cx, cz] = blockAt(b, 0, 0.5)
      if (clear.room(cx, cz) < 25 || out.some((o) => overlap(o, b))) continue
      if (shore && [-0.5, 0.5].some((a) => [0, 1].some((k) => shore.near(...blockAt(b, a, k), 3)))) continue
      settle(b)
      b.high = b.base + tall - b.bottom
      if (!unseen(b)) continue
      out.push(b)
      made++
    }
  }

  // Up the hill, and across the flat.
  if (town.hillside && id.ground) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (let i = 0; i < m.n; i++) {
      x0 = Math.min(x0, m.x[i]); x1 = Math.max(x1, m.x[i]); z0 = Math.min(z0, m.z[i]); z1 = Math.max(z1, m.z[i])
    }
    const taken: Block[] = [...out]
    const middles = taken.map((o) => blockAt(o, 0, 0.5))
    const scatter = (count: number, inland: boolean, where: 'hill' | 'low') => {
      for (let tries = 0, made = 0; made < count && tries < count * 60; tries++) {
        const x = x0 - 330 + rnd() * (x1 - x0 + 660)
        const z = z0 - 330 + rnd() * (z1 - z0 + 660)
        const near = nearest(m, x, z)
        if (isInland(m, id, x, z, near.i) !== inland || near.d > (inland ? 340 : 230) || near.d < 25) continue
        // Thicker low down.
        if (rnd() < near.d / 420) continue
        const wide = 8 + rnd() * 6
        const deep = 8 + rnd() * 5
        const r = rnd()
        // Mostly modest houses with a tall block here and there, so that the skyline steps.
        const tall = inland ? (r > 0.85 ? 28 + rnd() * 14 : 6 + 20 * r) * (1 - near.d / 800) : 5 + r * 10
        const yaw = Math.atan2(m.x[near.i] - x, m.z[near.i] - z) + Math.PI + (rnd() - 0.5) * 0.5
        const b: Block = {
          x, z, yaw, wide, high: 0, deep, bottom: 0, base: heightAt(x, z), tone: Math.floor(rnd() * tones),
          kind: rnd() < 0.3 ? 0 : 1, awning: 0, seed: rnd(), where, s: near.i * m.step,
        }
        const [cx, cz] = blockAt(b, 0, 0.5)
        if (shore && [-0.5, 0.5].some((a) => [0, 1].some((v) => shore.near(...blockAt(b, a, v), 6)))) continue
        if (taken.some((o, i) => {
          const dx = middles[i][0] - cx
          const dz = middles[i][1] - cz
          const near = (o.wide + wide) * 0.34 + 1.5
          return dx * dx + dz * dz < near * near
        }) || clear.room(cx, cz) < 25) continue
        const top = Math.min(b.base + tall, ceiling(b))
        settle(b)
        b.high = top - b.bottom
        if (top - b.base < 4.5 || !unseen(b)) continue
        out.push(b)
        taken.push(b)
        middles.push([cx, cz])
        made++
      }
    }
    scatter(town.hillside.count, true, 'hill')
    scatter(town.hillside.low, false, 'low')
  }

  for (const r of town.roofs ?? []) {
    samplePath(m, r.s, p)
    const b: Block = {
      x: p.x + Math.cos(p.yaw) * (r.deep / 2), z: p.z - Math.sin(p.yaw) * (r.deep / 2), yaw: p.yaw + Math.PI / 2,
      wide: r.wide, high: r.high, deep: r.deep, bottom: p.y + r.foot, base: p.y + r.foot, tone: 0, kind: 0, awning: 0, seed: 0.31, where: 'roof', s: r.s,
    }
    out.push(b)
  }
  return out
}

/** Do two footprints share ground? Looked at a few points of each. */
export function overlap(a: Block, b: Block): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > a.wide / 2 + a.deep + b.wide / 2 + b.deep) return false
  const inside = (o: Block, x: number, z: number) => {
    const lx = (x - o.x) * Math.cos(o.yaw) - (z - o.z) * Math.sin(o.yaw)
    const lz = (x - o.x) * Math.sin(o.yaw) + (z - o.z) * Math.cos(o.yaw)
    return Math.abs(lx) < o.wide / 2 && lz > 0 && lz < o.deep
  }
  const points = (o: Block, against: Block) => [-0.48, -0.25, 0, 0.25, 0.48].some((u) => [0.04, 0.33, 0.66, 0.96].some((v) => inside(against, ...blockAt(o, u, v))))
  return points(a, b) || points(b, a)
}

export function limitAt(at: [number, number][], s: number): number {
  if (s < at[0][0] - 40 || s > at[at.length - 1][0] + 40) return Infinity
  for (let i = 1; i < at.length; i++) {
    const [a, x] = at[i - 1]
    const [b, y] = at[i]
    if (s <= b) return x + (y - x) * Math.max(0, (s - a) / (b - a))
  }
  return at[at.length - 1][1]
}

/** The nearest sample of the road, and how far. */
export function nearest(m: TrackModel, x: number, z: number): { i: number; d: number } {
  let best = Infinity
  let at = 0
  // Coarsely first, then close round the best of those.
  for (let i = 0; i < m.n; i += 12) {
    const d = (m.x[i] - x) ** 2 + (m.z[i] - z) ** 2
    if (d < best) { best = d; at = i }
  }
  const from = at
  for (let j = from - 9; j <= from + 9; j += 3) {
    const i = (j + m.n) % m.n
    const d = (m.x[i] - x) ** 2 + (m.z[i] - z) ** 2
    if (d < best) { best = d; at = i }
  }
  return { i: at, d: Math.sqrt(best) }
}

/** On the landward side of the stretch of road that faces the hill. */
export function isInland(m: TrackModel, id: Identity, x: number, z: number, i: number): boolean {
  const g: Span | undefined = id.ground?.side
  if (!g || !within(i * m.step, g)) return false
  const right = -(x - m.x[i]) * Math.cos(m.yaw[i]) + (z - m.z[i]) * Math.sin(m.yaw[i]) > 0
  return (g.side === 'L') !== right
}

// --- The mesh -----------------------------------------------------------------------------------------------------

/** Four walls of a unit box and a parapet over them; aOut is in metres, whatever the size of the block. */
function blockShape(): THREE.BufferGeometry {
  const pos: number[] = []
  const out: number[] = []
  const nor: number[] = []
  const face: number[] = []
  const index: number[] = []
  const quad = (c: number[][], o: number[][], n: number[], f: number) => {
    const k = pos.length / 3
    for (let i = 0; i < 4; i++) {
      pos.push(...c[i])
      out.push(...o[i])
      nor.push(...n)
      face.push(f)
    }
    index.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  // Corners of the plan, going round: front left, front right, back right, back left.
  const plan = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]
  const lip = [[-0.35, -0.35], [0.35, -0.35], [0.35, 0.35], [-0.35, 0.35]]
  const normals = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]]
  const none = [0, 0, 0]
  for (let i = 0; i < 4; i++) {
    const [ax, az] = plan[i]
    const [bx, bz] = plan[(i + 1) % 4]
    quad([[ax, 0, az], [bx, 0, bz], [bx, 1, bz], [ax, 1, az]], [none, none, none, none], normals[i], i % 2)
    const oa = [lip[i][0], 0, lip[i][1]]
    const ob = [lip[(i + 1) % 4][0], 0, lip[(i + 1) % 4][1]]
    quad([[ax, 1, az], [bx, 1, bz], [bx, 1, bz], [ax, 1, az]], [oa, ob, [ob[0], 0.45, ob[2]], [oa[0], 0.45, oa[2]]], normals[i], 2)
  }
  quad(plan.map(([x, z]) => [x, 1, z]), lip.map(([x, z]) => [x, 0.45, z]), [0, 1, 0], 3)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('aOut', new THREE.Float32BufferAttribute(out, 3))
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1))
  g.setIndex(index)
  return g
}

const vec = (h: string) => `vec3(${new THREE.Color(h).toArray().map((v) => v.toFixed(4)).join(', ')})`

const INSTANCED = /* glsl */ `
      attribute vec3 aOut; attribute float aFace; attribute vec4 aSize; attribute vec3 aTone; attribute vec3 aLook;
      varying vec2 vU; varying vec3 vN; varying float vDist; varying vec4 vSize; varying vec3 vTone; varying vec3 vLook; varying float vFace;
      void main() {
        vec3 p = position + aOut / aSize.xyz;
        float wide = mod(aFace, 2.0) < 0.5 ? aSize.x : aSize.z;
        float along = mod(aFace, 2.0) < 0.5 ? position.x + 0.5 : position.z;
        // Along the face, and height above the street, both in metres.
        vU = vec2(along * wide, position.y * aSize.y - aSize.w);
        vSize = vec4(wide, aSize.y - aSize.w, aSize.y, aSize.w);
        vN = normalize(mat3(instanceMatrix) * (normal / (aSize.xyz * aSize.xyz)));
        vTone = aTone; vLook = aLook; vFace = aFace;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`

/** The fronts, drawn by the shader. `vertex` hands it each face's size in metres, its tone and its kind. */
export function frontMaterial(u: DuskUniforms, light: string, awning: string, vertex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: vertex,
    fragmentShader: /* glsl */ `
      varying vec2 vU; varying vec3 vN; varying float vDist; varying vec4 vSize; varying vec3 vTone; varying vec3 vLook; varying float vFace;
      ${light}
      ${NOISE_GLSL}
      // 1 inside |x| < half, softened over a pixel.
      float within1(float x, float half1, float w) { return clamp((half1 - abs(x)) / w + 0.5, 0.0, 1.0); }
      void main() {
        float kind = floor(vLook.x + 0.5), awn = floor(vLook.y + 0.5), seed = vLook.z;
        vec3 n = normalize(vN);
        vec3 lit = daylight(n) + vec3(0.24, 0.20, 0.16) * (1.0 - max(n.y, 0.0));
        vec3 wall = vTone * (0.94 + 0.12 * fract(seed * 13.0));
        vec3 c;
        if (vFace > 2.5) {
          c = fract(seed * 7.0) < 0.55 ? ${vec('#b06a4c')} : ${vec('#a9a398')};
          c *= 0.9 + 0.2 * noise(vU * 0.7 + seed * 20.0);
        } else if (vFace > 1.5) c = wall * 1.08;
        else {
          float u = vU.x, v = vU.y;
          float fu = max(fwidth(u), 1e-3), fv = max(fwidth(v), 1e-3);
          // Two steps of distance: the small things go first, then the windows themselves.
          float near = 1.0 - smoothstep(0.035, 0.11, max(fu, fv));
          float mid = 1.0 - smoothstep(0.28, 0.85, max(fu, fv));
          float bays = max(1.0, floor(vSize.x / 3.4)), bay = vSize.x / bays;
          float col = floor(u / bay), bx = (fract(u / bay) - 0.5) * bay;
          float floorNo = floor(v / 3.1), fy = v - floorNo * 3.1;
          float r = hash(vec2(col + seed * 57.0, floorNo + seed * 91.0));
          // Glass holds some of the sky, more towards the top of each pane.
          vec3 glass = ${vec('#4a5764')} * (0.6 + 0.45 * r) + vec3(0.07, 0.11, 0.17) * clamp(fy / 2.6, 0.0, 1.0) + vec3(0.09, 0.12, 0.15) * r * r * r;
          vec3 pale = mix(wall, ${vec('#efebe0')}, 0.75);
          vec3 shut = fract(seed * 5.0) < 0.3 ? ${vec('#5d7a66')} : fract(seed * 5.0) < 0.55 ? ${vec('#6d87a3')} : fract(seed * 5.0) < 0.75 ? ${vec('#8a6248')} : ${vec('#e8e4da')};
          float top = step(v, vSize.y - 0.7);
          // Far off, the floors still show as soft bands, then one colour.
          vec3 flat1 = mix(wall, glass, 0.2);
          c = wall;
          if (kind < 0.5) {
            // French windows behind balconies the whole width: pale slab, rail, and the shade under the one above.
            float frame = within1(bx, 0.76, fu) * within1(fy - 1.28, 1.18, fv);
            c = mix(c, pale, frame);
            float win = within1(bx, 0.66, fu) * within1(fy - 1.24, 1.1, fv);
            // The reveal: shade along the top and one side.
            vec3 pane = glass * (1.0 - 0.45 * max(smoothstep(1.95 - fv, 2.1 + fv, fy), smoothstep(0.42, 0.5, -bx)) * near);
            c = mix(c, pane, win);
            c = mix(c, pale, win * max(within1(bx, 0.035, fu), within1(fy - 1.85, 0.03, fv)) * near);
            c = mix(c, c * 0.66, smoothstep(2.45 - fv, 2.65 + fv, fy));
            float rail = within1(fy - 0.62, 0.42, fv);
            float bars = mix(0.45, within1(fract(u / 0.16) - 0.5, 0.2, fu / 0.16), near);
            bool solid = fract(seed * 3.0) < 0.6;
            c = mix(c, solid ? wall * 1.18 : ${vec('#57605f')}, rail * (solid ? 0.9 : 0.2 + 0.55 * bars));
            c = mix(c, wall * 1.22, within1(fy - 1.07, 0.05, fv));
            c = mix(c, wall * 1.34, within1(fy - 0.1, 0.19, fv));
            c *= 1.0 - 0.3 * within1(fy - 0.4, 0.11, fv);
            c = mix(c, wall * 0.5, within1(fy - 3.02, 0.08, fv));
          } else if (kind < 1.5) {
            // Tall windows with shutters, each with its sill and surround.
            float frame = within1(bx, 0.74, fu) * within1(fy - 1.55, 1.05, fv);
            c = mix(c, pale, frame);
            float win = within1(bx, 0.6, fu) * within1(fy - 1.55, 0.92, fv);
            vec3 pane = glass * (1.0 - 0.45 * max(smoothstep(2.15 - fv, 2.35 + fv, fy), smoothstep(0.36, 0.46, -bx)) * near);
            c = mix(c, pane, win);
            c = mix(c, pale, win * max(within1(bx, 0.035, fu), within1(fy - 2.0, 0.03, fv)) * near);
            float leaf = within1(abs(bx) - 0.96, 0.22, fu) * within1(fy - 1.55, 0.95, fv) * step(0.3, r);
            c = mix(c, shut * (0.85 + 0.15 * mix(1.0, step(0.4, fract(fy / 0.16)), near)), leaf);
            c = mix(c, pale, within1(fy - 0.45, 0.07, fv) * within1(bx, 0.82, fu));
            c = mix(c, c * 0.7, within1(fy - 0.32, 0.07, fv) * within1(bx, 0.8, fu) * mid);
            c = mix(c, wall * 1.2, within1(fy - 0.02, 0.06, fv));
          } else if (kind < 2.5) {
            // White and grey bands, round-fronted bays shaded from side to side.
            float round1 = cos(clamp(bx / (bay * 0.5), -1.0, 1.0) * 1.35);
            c = fy < 1.15 ? wall * 1.05 : ${vec('#8d9093')};
            float win = within1(fy - 2.05, 0.8, fv) * within1(bx, bay * 0.42, fu);
            c = mix(c, glass, win);
            c = mix(c, pale, win * within1(abs(fract(u / 0.95) - 0.5) - 0.47, 0.03, fu / 0.95) * near);
            c = mix(c, wall * 1.2, within1(fy - 1.15, 0.09, fv));
            c *= 0.72 + 0.34 * round1;
            flat1 = mix(wall, ${vec('#8d9093')}, 0.45);
          } else if (kind < 3.5) {
            // Upright concrete ribs with dark glass between.
            float rib = within1(fract(u / 1.7) - 0.5, 0.17, fu / 1.7);
            c = mix(glass, wall, rib);
            c = mix(c, wall * 0.9, within1(fy - 0.15, 0.2, fv));
            flat1 = mix(wall, glass, 0.45);
          } else if (kind < 4.5) {
            // Long low decks.
            c = mix(wall * 1.05, glass, within1(fy - 1.7, 0.75, fv));
            c = mix(c, ${vec('#56616a')}, within1(fy - 0.75, 0.35, fv) * (0.35 + 0.5 * mix(0.5, within1(fract(u / 0.3) - 0.5, 0.12, fu / 0.3), near)));
            c = mix(c, wall * 1.15, within1(fy - 2.85, 0.28, fv));
            flat1 = mix(wall, glass, 0.3);
          } else if (kind < 5.5) {
            // A garden or retaining wall: courses of stone, a coping, and greenery spilling over it.
            c = wall * (0.86 + 0.2 * hash(vec2(floor(u / 0.9 + 0.5 * floor(v / 0.45)), floor(v / 0.45))) * near);
            c = mix(c, wall * 1.2, step(vSize.y - 0.25, v));
            // Small leaves in ragged falls from the top.
            float fall = noise(vec2(u * 0.45, seed * 9.0));
            float leaf = smoothstep(0.55, 0.65, noise(vec2(u * 3.1, v * 3.7) + seed * 9.0) * 0.55 + smoothstep(vSize.y - 0.3 - 1.3 * fall, vSize.y, v) * 0.6) * near;
            c = mix(c, ${vec('#5a6e3c')} * (0.7 + 0.6 * noise(vec2(u, v) * 3.0)), leaf);
            flat1 = mix(wall, ${vec('#5a6e3c')}, 0.25);
          } else {
            // Tall arched windows between pilasters, a heavy cornice to each floor.
            float ay = fy - 1.55;
            float d = ay > 0.0 ? length(vec2(bx, ay)) : abs(bx);
            float tall = step(-1.25, ay);
            c = mix(c, pale, (1.0 - smoothstep(0.92 - fu, 0.92 + fu, d)) * tall);
            c = mix(c, glass, (1.0 - smoothstep(0.68 - fu, 0.68 + fu, d)) * step(-1.15, ay));
            c = mix(c, pale, within1(bx, 0.04, fu) * step(-1.15, ay) * step(ay, 0.66) * near);
            c = mix(c, wall * 1.2, within1(abs(bx) - bay * 0.5, 0.22, fu) * mid);
            c = mix(c, wall * 1.3, within1(fy - 0.08, 0.14, fv));
            c *= 1.0 - 0.3 * within1(fy - 2.95, 0.1, fv) * mid;
          }
          // Shops at street level, some under canvas.
          if (v < 3.4 && kind != 3.0 && kind != 5.0 && kind != 6.0) {
            // A shop window in a pale frame between stone piers, with its mullions and a low stall riser.
            vec3 shop = wall * 0.86;
            float frame = within1(bx, bay * 0.5 - 0.42, fu) * within1(v - 1.45, 1.45, fv);
            shop = mix(shop, pale * 0.92, frame);
            float win = within1(bx, bay * 0.5 - 0.55, fu) * within1(v - 1.6, 1.15, fv);
            vec3 pane = vec3(0.07, 0.09, 0.12) + vec3(0.08, 0.11, 0.15) * clamp((v - 0.5) / 2.2 + 0.3 * sin(u * 0.9 + v * 1.7), 0.0, 1.0) + 0.05 * hash(vec2(col, seed * 9.0));
            pane *= 1.0 - 0.4 * smoothstep(2.4 - fv, 2.75 + fv, v) * near;
            shop = mix(shop, pane, win);
            shop = mix(shop, pale * 0.8, win * max(within1(abs(bx) - 0.42, 0.035, fu), within1(v - 2.2, 0.035, fv)) * near);
            shop = mix(shop, wall * 1.1, within1(v - 3.25, 0.15, fv));
            float canvas = within1(v - 2.75, 0.4, fv) * within1(bx, bay * 0.44, fu);
            vec3 cloth = awn > 0.5 ? ${vec(awning)} : hash(vec2(col, seed * 40.0)) < 0.25 ? ${vec('#a8453a')} : ${vec('#d9cfb8')};
            float there = max(awn, step(0.72, hash(vec2(col + 3.0, seed * 17.0))));
            shop = mix(shop, cloth * (0.9 + 0.1 * step(0.5, fract(u / 0.5)) * near), canvas * there);
            shop *= 1.0 - 0.4 * within1(v - 2.2, 0.16, fv) * there * within1(bx, bay * 0.44, fu);
            c = shop;
            flat1 = mix(wall, glass, 0.4);
          }
          // Cornice under the roof, and the corners a shade paler.
          if (kind != 5.0) c = mix(wall * 1.12, c, top);
          flat1 = mix(wall * 1.05, flat1, top);
          c = mix(flat1, c, mid);
          c = mix(c, wall * 1.16, within1(abs(u - vSize.x * 0.5) - vSize.x * 0.5, 0.35, fu) * mid);
          // Below the street: a stone footing.
          c = mix(c, ${vec('#8f8473')} * (0.9 + 0.2 * noise(vec2(u, v) * 0.8)), step(v, 0.0));
          // Grime and contact shade at the foot.
          c *= mix(0.68, 1.0, smoothstep(-0.2, 1.6, v));
        }
        gl_FragColor = vec4(fogged(c * lit, vDist), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

/** `light` = the block of GLSL with fogged and daylight in it. */
export function buildTown(u: DuskUniforms, blocks: Block[], palette: string[], light: string, awning = '#3d67b0'): THREE.InstancedMesh {
  const shape = blockShape()
  const size = new Float32Array(blocks.length * 4)
  const tone = new Float32Array(blocks.length * 3)
  const look = new Float32Array(blocks.length * 3)
  const colours = palette.map((h) => new THREE.Color(h))
  const material = frontMaterial(u, light, awning, INSTANCED)
  const mesh = new THREE.InstancedMesh(shape, material, Math.max(1, blocks.length))
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const at = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const mat = new THREE.Matrix4()
  blocks.forEach((b, i) => {
    q.setFromAxisAngle(up, b.yaw)
    mesh.setMatrixAt(i, mat.compose(at.set(b.x, b.bottom, b.z), q, scale.set(b.wide, b.high, b.deep)))
    size.set([b.wide, b.high, b.deep, b.base - b.bottom], i * 4)
    const t = colours[b.tone % colours.length]
    tone.set([t.r * 0.9, t.g * 0.9, t.b * 0.9], i * 3)
    look.set([b.kind, b.awning, b.seed], i * 3)
  })
  shape.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 4))
  shape.setAttribute('aTone', new THREE.InstancedBufferAttribute(tone, 3))
  shape.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 3))
  mesh.count = blocks.length
  mesh.computeBoundingSphere()
  mesh.matrixAutoUpdate = false
  mesh.frustumCulled = false
  return mesh
}
