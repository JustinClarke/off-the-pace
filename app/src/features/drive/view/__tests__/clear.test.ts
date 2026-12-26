// Nothing solid may stand on the road: the ground stays below it, all the way round, on every exported track.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildTrack, newPathPoint } from '../../../replay/onboard/track'
import { Road } from '../../../replay/onboard/road'
import { buildGarages, buildTerrain } from '../../../replay/onboard/scenery'
import type { DriveTrackFile } from '../../core/types'
import { duskUniforms } from '../dusk'
import { worldAt } from '../ground'
import { buildLine } from '../line'
import { Clearance, TREE_KINDS, planWorld, seedOf } from '../plan'
import { buildFence } from '../walls'
import { Heights, SHAPES, TREE_WIDE, buildBanks, trimGarages } from '../world'

/** Heights of a mesh above a point, found through 20 m cells. */
function heights(mesh: THREE.Mesh) {
  const P = mesh.geometry.getAttribute('position').array
  const I = mesh.geometry.index!.array
  const cells = new Map<string, number[]>()
  const cell = (v: number) => Math.floor(v / 20)
  for (let t = 0; t < I.length; t += 3) {
    const xs = [P[I[t] * 3], P[I[t + 1] * 3], P[I[t + 2] * 3]].map(cell)
    const zs = [P[I[t] * 3 + 2], P[I[t + 1] * 3 + 2], P[I[t + 2] * 3 + 2]].map(cell)
    for (let a = Math.min(...xs); a <= Math.max(...xs); a++)
      for (let b = Math.min(...zs); b <= Math.max(...zs); b++) {
        const list = cells.get(`${a},${b}`)
        if (list) list.push(t)
        else cells.set(`${a},${b}`, [t])
      }
  }
  return (x: number, z: number): number[] => (cells.get(`${cell(x)},${cell(z)}`) ?? []).flatMap((t) => {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3]
    const e = (P[b + 2] - P[c + 2]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 2] - P[c + 2])
    if (Math.abs(e) < 1e-6) return []
    const u = ((P[b + 2] - P[c + 2]) * (x - P[c]) + (P[c] - P[b]) * (z - P[c + 2])) / e
    const v = ((P[c + 2] - P[a + 2]) * (x - P[c]) + (P[a] - P[c]) * (z - P[c + 2])) / e
    return u < 0 || v < 0 || u + v > 1 ? [] : [u * P[a + 1] + v * P[b + 1] + (1 - u - v) * P[c + 1]]
  })
}

const DIR = resolve(__dirname, '../../../../../public/data/drive')
const ids = existsSync(DIR) ? readdirSync(DIR).filter((d) => existsSync(`${DIR}/${d}/track.json`)) : []
const shared = { uAccent: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogK: { value: 0 }, uStatus: { value: new THREE.Color() } }

describe.skipIf(!ids.length)('nothing stands on the road', () => {
  it.each(ids)('the ground stays below: %s', (id) => {
    const f = JSON.parse(readFileSync(`${DIR}/${id}/track.json`, 'utf8')) as DriveTrackFile
    const m = buildTrack(f.track, f.widths)
    const p = buildTerrain(m, shared).geometry.getAttribute('position').array
    // A grid of triangles, corners a, a + nx, a + 1: read the plane under a point.
    let nx = 1
    while (p[nx * 3 + 2] === p[2]) nx++
    const cell = p[3] - p[0]
    const height = (x: number, z: number) => {
      const u = (x - p[0]) / cell
      const w = (z - p[2]) / cell
      const a = Math.floor(w) * nx + Math.floor(u)
      const fu = u % 1
      const fw = w % 1
      const y = (i: number) => p[i * 3 + 1]
      return fu + fw <= 1
        ? y(a) + (y(a + 1) - y(a)) * fu + (y(a + nx) - y(a)) * fw
        : y(a + nx + 1) + (y(a + nx) - y(a + nx + 1)) * (1 - fu) + (y(a + 1) - y(a + nx + 1)) * (1 - fw)
    }
    const q = newPathPoint()
    let worst = -Infinity
    let at = ''
    for (let i = 0; i < m.n; i += 2) {
      for (const lat of [-m.vergeL[i], -m.halfL[i], 0, m.halfR[i], m.vergeR[i]]) {
        worldAt(m, i * m.step, lat, q)
        const over = height(q.x, q.z) - q.y
        if (over > worst) { worst = over; at = `s ${Math.round(i * m.step)}, lat ${lat.toFixed(1)}` }
      }
    }
    expect(worst, at).toBeLessThan(0)
  })

  it.each(ids)('nor does a verge or the pit lane: %s', (id) => {
    const f = JSON.parse(readFileSync(`${DIR}/${id}/track.json`, 'utf8')) as DriveTrackFile
    const m = buildTrack(f.track, f.widths)
    const meshes = new Road(m, shared).group.children.map((c) => heights(c as THREE.Mesh))
    // A bridge belongs overhead, once there is room to drive under it.
    const roof = m.bridge.some((b) => b > 0) ? 5 : Infinity
    const q = newPathPoint()
    const bad: string[] = []
    for (let i = 0; i < m.n; i += 2)
      for (const lat of [-0.95 * m.halfL[i], 0, 0.95 * m.halfR[i]]) {
        worldAt(m, i * m.step, lat, q)
        for (const h of meshes) for (const y of h(q.x, q.z)) if (y - q.y > 0.15 && y - q.y < roof) bad.push(`s ${Math.round(i * m.step)}: ${(y - q.y).toFixed(1)} m`)
      }
    expect(bad).toEqual([])
  })

  it.each(ids)('nor does anything built beside it: %s', (id) => {
    const f = JSON.parse(readFileSync(`${DIR}/${id}/track.json`, 'utf8')) as DriveTrackFile
    const m = buildTrack(f.track, f.widths)
    const u = duskUniforms(0, 0)
    const line = buildLine(m, f.racingLine, f.track.corners)
    const heights = new Heights(buildTerrain(m, shared))
    const plan = planWorld(m, line, seedOf(id), heights.at)
    // Every stretch of road, by 16 m cells: is this point above or on any of them, wherever on the lap they are?
    const cells = new Map<string, number[]>()
    for (let i = 0; i < m.n; i++) {
      const k = `${Math.floor(m.x[i] / 16)},${Math.floor(m.z[i] / 16)}`
      cells.set(k, [...(cells.get(k) ?? []), i])
    }
    /** Metres outside the nearest road edge; negative = over the road. */
    const outside = (x: number, z: number) => {
      let best = 99
      const a = Math.floor(x / 16)
      const b = Math.floor(z / 16)
      for (let i = a - 2; i <= a + 2; i++) for (let j = b - 2; j <= b + 2; j++) for (const q of cells.get(`${i},${j}`) ?? []) {
        const dx = x - m.x[q]
        const dz = z - m.z[q]
        if (Math.abs(dx * Math.sin(m.yaw[q]) + dz * Math.cos(m.yaw[q])) > m.step * 1.5) continue
        const lat = -dx * Math.cos(m.yaw[q]) + dz * Math.sin(m.yaw[q])
        best = Math.min(best, lat > 0 ? lat - m.halfR[q] : -lat - m.halfL[q])
      }
      return best
    }
    const bad: string[] = []
    const check = (what: string, x: number, z: number, room: number) => {
      const o = outside(x, z)
      if (o < room) bad.push(`${what} at ${x.toFixed(0)}, ${z.toFixed(0)}: ${o.toFixed(1)} m`)
    }
    for (const [what, spots, shape] of [['mast', plan.masts, SHAPES.mast()], ['stand', plan.stands, SHAPES.stand()], ['post', plan.posts, SHAPES.post()]] as const) {
      const P = shape.getAttribute('position')
      for (const p of spots) {
        const a = p.yaw - (Math.sign(p.lat) * Math.PI) / 2
        for (let v = 0; v < P.count; v++) {
          check(what, p.x + P.getX(v) * Math.cos(a) + P.getZ(v) * Math.sin(a), p.z - P.getX(v) * Math.sin(a) + P.getZ(v) * Math.cos(a), 0.4)
        }
      }
    }
    const clear = new Clearance(m)
    for (const t of plan.trees) {
      expect(t.kind).toBeLessThan(TREE_KINDS)
      const r = (TREE_WIDE[t.kind] * t.h) / 2
      for (let a = 0; a < 6.28; a += 0.785) check('tree', t.x + Math.cos(a) * r, t.z + Math.sin(a) * r, 0.4)
      if (clear.inView(t.x, t.z)) bad.push('a tree across the view of the road ahead')
    }
    for (const mesh of [buildFence(m, u, plan), buildBanks(m, u, heights.at, plan.clear)]) {
      const P = mesh?.geometry.getAttribute('position')
      if (P) for (let v = 0; v < P.count; v++) check(mesh === null ? '' : 'fence or bank', P.getX(v), P.getZ(v), 0.2)
    }
    const garages = buildGarages(m, u)
    if (garages && trimGarages(garages, m)) {
      const P = garages.geometry.getAttribute('position')
      for (const v of new Set(garages.geometry.index!.array)) check('garage', P.getX(v), P.getZ(v), 0.2)
    }
    expect(bad.slice(0, 5)).toEqual([])
    // And there is a world: this is not passing because nothing was built.
    expect(plan.trees.length).toBeGreaterThan(300)
    expect(plan.masts.length).toBeGreaterThan(10)
    expect(plan.stands.length).toBeGreaterThan(3)
  }, 30000)
})
