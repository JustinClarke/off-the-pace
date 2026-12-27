// Monaco's harbour, town and tunnel: numbers only, so each piece can be held against the walls, the road and the boards.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { mod } from '../../../replay/onboard/math'
import { buildTerrain } from '../../../replay/onboard/scenery'
import { buildTrack, newPathPoint, samplePath } from '../../../replay/onboard/track'
import { streetOf } from '../../core/street'
import type { CarSim, DriveTrackFile } from '../../core/types'
import { sunDirection } from '../day'
import { duskUniforms } from '../dusk'
import { planLandmarks } from '../landmarks'
import { planStands, planStreetLamps } from '../props'
import { bakeShade } from '../shade'
import { SPECIES, crown, planTrees } from '../trees'
import { Effects } from '../effects'
import { worldAt } from '../ground'
import { identityOf } from '../identity'
import { buildLine } from '../line'
import { Clearance, planWorld, seedOf } from '../plan'
import { blockAt, hides, limitAt, planTown, sightLines } from '../town'
import { buildTunnel, exposureAt } from '../tunnel'
import { Shore, boatCorners, planBoats, shapeGround } from '../water'
import { Heights } from '../world'

const FILE = resolve(__dirname, '../../../../../public/data/drive/2025_8/track.json')

function make() {
  const f = JSON.parse(readFileSync(FILE, 'utf8')) as DriveTrackFile
  const id = identityOf('2025_8')!
  const m = buildTrack(f.track, f.widths, streetOf('2025_8'))
  const u = duskUniforms(0, 0.001)
  const line = buildLine(m, f.racingLine, f.track.corners)
  const ground = buildTerrain(m, u)
  const shore = new Shore(m, id.water!)
  shapeGround(ground, m, id, shore)
  const heights = new Heights(ground)
  const plan = planWorld(m, line, seedOf('2025_8'), heights.at, id)
  const landmarks = planLandmarks(m, id, heights.at)
  const stands = planStands(m, id, plan.clear)
  const blocks = [...landmarks, ...stands, ...planTown(m, line, id, plan.clear, heights.at, shore, seedOf('2025_8'), [...landmarks, ...stands])]
  const plants = planTrees(m, line, id, plan.clear, heights.at, shore, blocks, seedOf('2025_8'))
  const shade = bakeShade(m, sunDirection(id.day!), blocks, plants)
  const boats = planBoats(m, id.water!, shore, seedOf('2025_8'))
  return { id, m, u, line, ground, shore, plan, blocks, boats, landmarks, stands, plants, shade }
}

describe.skipIf(!existsSync(FILE))('Monaco harbour, town and tunnel', () => {
  const w = make()
  const walls = new Clearance({ ...w.m, pit: null })
  const tunnel = w.id.tunnels![0]

  it('keeps the water off the road and outside the walls', () => {
    const q = newPathPoint()
    for (let i = 0; i < w.m.n; i++) {
      worldAt(w.m, i * w.m.step, 0, q)
      expect(w.shore.inside(q.x, q.z), `s ${Math.round(i * w.m.step)}`).toBe(false)
    }
    expect(Math.min(...w.shore.edge.map(([x, , z]) => walls.room(x, z)))).toBeGreaterThan(0.4)
  })

  it('keeps the shaped ground below the road', () => {
    const p = w.ground.geometry.getAttribute('position').array
    let nx = 1
    while (p[nx * 3 + 2] === p[2]) nx++
    const cell = p[3] - p[0]
    const height = (x: number, z: number) => {
      const u = (x - p[0]) / cell
      const v = (z - p[2]) / cell
      const a = Math.floor(v) * nx + Math.floor(u)
      const fu = u % 1
      const fw = v % 1
      const y = (i: number) => p[i * 3 + 1]
      return fu + fw <= 1
        ? y(a) + (y(a + 1) - y(a)) * fu + (y(a + nx) - y(a)) * fw
        : y(a + nx + 1) + (y(a + nx) - y(a + nx + 1)) * (1 - fu) + (y(a + 1) - y(a + nx + 1)) * (1 - fw)
    }
    const q = newPathPoint()
    let worst = -Infinity
    let at = ''
    for (let i = 0; i < w.m.n; i++)
      for (const lat of [-w.m.vergeL[i], -w.m.halfL[i], 0, w.m.halfR[i], w.m.vergeR[i]]) {
        worldAt(w.m, i * w.m.step, lat, q)
        const over = height(q.x, q.z) - q.y
        if (over > worst) { worst = over; at = `s ${Math.round(i * w.m.step)}` }
      }
    expect(worst, at).toBeLessThan(0)
  })

  it('floats every boat wholly, and away from the walls', () => {
    expect(w.boats.length).toBeGreaterThan(100)
    for (const b of w.boats)
      for (const [x, z] of boatCorners(b)) {
        expect(w.shore.inside(x, z)).toBe(true)
        expect(walls.room(x, z)).toBeGreaterThanOrEqual(8)
      }
  })

  it('stands every front outside the walls and the pit', () => {
    let least = Infinity
    for (const b of w.blocks) {
      if (b.where === 'roof') continue
      const n = Math.ceil(b.wide / 2)
      for (let i = 0; i <= n; i++)
        for (const back of [0, 1]) least = Math.min(least, w.plan.clear.room(...blockAt(b, i / n - 0.5, back)))
    }
    for (const b of w.blocks) if (b.where !== 'roof' && [-0.5, 0, 0.5].some((a) => [0, 1].some((v) => w.plan.clear.room(...blockAt(b, a, v)) < 0.4))) console.log('wall', JSON.stringify('look' in b ? b.look : [b.s, b.where]))
    for (const b of w.blocks) if (sightLines(w.m, w.line, w.id.boards).some((v) => hides(b, v.eye, v.board))) console.log('hide', JSON.stringify('look' in b ? b.look : 'seats' in b ? ['stand', b.s] : [b.s, b.where]))
    for (const t of w.plants) if (sightLines(w.m, w.line, w.id.boards).some((v) => hides(crown(t), v.eye, v.board))) console.log('plant', t.s, t.kind)
    expect(least).toBeGreaterThanOrEqual(0.4)
  })

  it('keeps the harbour fronts low enough to see over', () => {
    const h = w.id.town!.highest!
    const p = newPathPoint()
    for (const b of w.blocks) {
      // Its own buildings have their sizes from the brief.
      if (b.where !== 'front' || 'look' in b || 'seats' in b || b.s < 1875 || b.s > 2400) continue
      samplePath(w.m, b.s, p)
      const [x, z] = blockAt(b, 0, 0)
      const right = -(x - p.x) * Math.cos(p.yaw) + (z - p.z) * Math.sin(p.yaw) > 0
      if (right) expect(b.bottom + b.high - b.base, `s ${Math.round(b.s)}`).toBeLessThanOrEqual(limitAt(h.at, b.s) + 0.01)
    }
  })

  it('leaves every board in sight from the line', () => {
    const sights = sightLines(w.m, w.line, w.id.boards)
    expect(sights.length).toBeGreaterThan(100)
    const hidden = sights.filter((v) => [...w.blocks, ...w.plants.map(crown)].some((b) => hides(b, v.eye, v.board))).map((v) => v.name)
    expect(hidden).toEqual([])
    // Under the roof: between the walls and below it, all the way along the look.
    const through: string[] = []
    for (const v of sights)
      for (let i = 0; i <= 40; i++) {
        const at = v.eye.map((e, k) => e + ((v.board[k] - e) * i) / 40)
        let near = 0
        for (let j = 1; j < w.m.n; j++) if (Math.hypot(w.m.x[j] - at[0], w.m.z[j] - at[2]) < Math.hypot(w.m.x[near] - at[0], w.m.z[near] - at[2])) near = j
        const s = near * w.m.step
        if (s < tunnel.from || s > tunnel.to) continue
        const lat = -(at[0] - w.m.x[near]) * Math.cos(w.m.yaw[near]) + (at[2] - w.m.z[near]) * Math.sin(w.m.yaw[near])
        if (lat < -w.m.vergeL[near] - tunnel.left || lat > w.m.vergeR[near] + tunnel.right || at[1] - w.m.y[near] > tunnel.high) through.push(v.name)
      }
    expect([...new Set(through)]).toEqual([])
  })

  it('builds every landmark and stand it is told to', () => {
    expect(w.landmarks.length).toBe(w.id.landmarks!.length)
    expect(w.stands.length).toBeGreaterThan(20)
  })

  it('keeps every crown off the road, and every lamp post behind the wall', () => {
    expect(w.plants.length).toBeGreaterThan(250)
    for (const t of w.plants) {
      // Over the wall only when high enough, and never to the road: two metres in at most.
      const reach = w.plan.clear.room(t.x, t.z) - (SPECIES[t.kind].wide * t.h) / 2
      expect(reach, `s ${Math.round(t.s)}`).toBeGreaterThanOrEqual(SPECIES[t.kind].low * t.h >= 5 ? -1.6 : -0.9)
    }
    const lamps = planStreetLamps(w.m, w.line, w.id, w.plan.clear)
    expect(lamps.length).toBeGreaterThan(50)
    for (const l of lamps) expect(walls.room(l.x, l.z)).toBeGreaterThanOrEqual(0.6)
  })

  it('shades part of the road and leaves most of it in the sun', () => {
    let lit = 0
    let open = 0
    for (let s = 0; s < w.m.length; s += 2) {
      const v = w.shade.at(s, 0)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
      if (s > tunnel.from && s < tunnel.to) continue
      open++
      lit += v
    }
    expect(lit / open).toBeGreaterThanOrEqual(0.8)
    expect(lit / open).toBeLessThanOrEqual(0.97)
  })

  it('leaves the tunnel clear over the road, and ends it where it should', () => {
    const g = buildTunnel(w.u, w.m, w.id.tunnels!, '', { value: 0 })
    for (const mesh of g) {
      const a = mesh.geometry.getAttribute('aAt')
      for (let i = 0; i < a.count; i++) {
        const s = a.getX(i)
        const j = Math.round(mod(s, w.m.length) / w.m.step)
        if (a.getY(i) > -w.m.vergeL[j] + 0.01 && a.getY(i) < w.m.vergeR[j] - 0.01) expect(a.getZ(i), `s ${Math.round(s)}`).toBeGreaterThanOrEqual(5.4)
        expect(s).toBeGreaterThanOrEqual(1485)
        expect(s).toBeLessThanOrEqual(1875)
      }
    }
  })

  it('changes exposure slowly, and hardly at all when calm', () => {
    for (const calm of [false, true]) {
      let was = exposureAt(w.id.tunnels!, 0, 1, calm)
      let step = 0
      let top = 0
      for (let s = 1; s < w.m.length; s++) {
        const e = exposureAt(w.id.tunnels!, s, 1, calm)
        step = Math.max(step, Math.abs(e - was))
        top = Math.max(top, e)
        was = e
      }
      expect(step).toBeLessThanOrEqual(0.02)
      expect(top).toBeLessThanOrEqual(calm ? 1.12 : tunnel.exposure + 1e-6)
    }
  })

  it('treats the wide paving as road: no dust, black tyre marks', () => {
    const car = { v: 40, vLat: 0, yaw: 0, slipFront: 0, slipRear: 1.8, throttle: 1, hit: 0, s: 0 } as unknown as CarSim
    const run = (surface: 'road' | 'paving' | 'verge') => {
      const fx = new Effects(w.m, w.u)
      let dust = 0
      const spawn = (fx as unknown as { spawn: (...a: number[]) => void }).spawn
      ;(fx as unknown as { spawn: (...a: number[]) => void }).spawn = function (this: Effects, ...a: number[]) {
        if (a[0] === 1) dust++
        spawn.apply(this, a)
      }
      car.wheels = [surface, surface, surface, surface]
      for (let i = 0; i < 30; i++) {
        fx.update(car, new THREE.Matrix4().makeTranslation(0, 0, i * 0.7), 1 / 60, false)
      }
      const ink = Array.from(fx.marks.geometry.getAttribute('aInk')?.array ?? fx.marks.geometry.getAttribute('color').array)
      return { dust, ink }
    }
    expect(run('verge').dust).toBeGreaterThan(0)
    expect(run('paving').dust).toBe(0)
    expect(run('paving').ink).toEqual(run('road').ink)
  })
})
