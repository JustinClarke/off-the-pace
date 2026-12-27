// A circuit may have a look of its own. Every other one must be built exactly as before, by the same code: the hashes here
// were recorded before any circuit had one.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { FOG_GLSL, Road } from '../../../replay/onboard/road'
import { Glow, buildGantry, buildGarages, buildTerrain } from '../../../replay/onboard/scenery'
import { buildTrack } from '../../../replay/onboard/track'
import { streetOf } from '../../core/street'
import type { DriveTrackFile } from '../../core/types'
import { DUSK_GLSL, buildSky, duskUniforms } from '../dusk'
import { GhostCar, PlayerCar } from '../car'
import { DAY_EDGE, DAY_PAINT, DAY_ROAD, contrast, dayLightOn, dayUniforms, onScreen, toDay, type Rgb } from '../day'
import { Effects } from '../effects'
import { identityOf } from '../identity'
import { buildLine } from '../line'
import { Clearance, lampLight, planWorld, seedOf } from '../plan'
import { RoadPaint, driveShader, sideStrip } from '../roadPaint'
import { CoachMarks } from '../marks'
import { Signs } from '../signs'
import { buildBridgeUnderside, buildFence, buildWalls, wallShader } from '../walls'
import { Shore, shapeGround } from '../water'
import { Heights, bankShader, buildBanks, buildKit, lightGantry, lightGarages, paintGround, trimGarages } from '../world'

const DIR = resolve(__dirname, '../../../../../public/data/drive')
const ids = existsSync(DIR) ? readdirSync(DIR).filter((d) => existsSync(`${DIR}/${d}/track.json`)) : []
const load = (id: string) => JSON.parse(readFileSync(`${DIR}/${id}/track.json`, 'utf8')) as DriveTrackFile

function hash(...parts: unknown[]): string {
  const h = createHash('sha256')
  const add = (v: unknown) => {
    if (ArrayBuffer.isView(v)) h.update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))
    else if (Array.isArray(v)) v.forEach(add)
    else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) { h.update(k); add((v as Record<string, unknown>)[k]) }
    else h.update(String(v))
  }
  parts.forEach(add)
  return h.digest('hex').slice(0, 16)
}

const shape = (o: THREE.Object3D | null) => {
  if (!o) return null
  const mesh = o as THREE.InstancedMesh
  const g = mesh.geometry
  return [
    Object.keys(g.attributes).sort().map((k) => [k, g.getAttribute(k).array]), g.index?.array ?? null,
    mesh.instanceMatrix?.array ?? null, mesh.isInstancedMesh ? mesh.count : null,
  ]
}
const text = (o: THREE.Object3D | null) => {
  if (!o) return null
  const m = (o as THREE.Mesh).material as THREE.ShaderMaterial
  // Uniform values too, where they are plain: a shader is what it is fed as well as what it says.
  const values = Object.keys(m.uniforms).sort().map((k) => {
    const v = m.uniforms[k].value
    if (typeof v === 'number') return [k, v]
    if (v?.isColor || v?.isVector3 || v?.isVector2 || v?.isVector4) return [k, v.toArray()]
    return [k, Array.isArray(v) ? v.map((q) => q.toArray?.() ?? q) : '']
  })
  return [m.vertexShader, m.fragmentShader, values]
}

/** Everything the stage builds that does not need a graphics chip, in the order it builds it. */
function build(id: string) {
  const f = load(id)
  const identity = identityOf(id)
  const m = buildTrack(f.track, f.widths, streetOf(id))
  const u = duskUniforms(m.yaw[0] + 0.55, 0.00125)
  if (identity?.day) dayUniforms(u, identity.day)
  const line = buildLine(m, f.racingLine, f.track.corners)
  const ground = buildTerrain(m, u)
  if (identity) shapeGround(ground, m, identity, identity.water ? new Shore(m, identity.water) : null)
  const heights = new Heights(ground)
  const plan = planWorld(m, line, seedOf(id), heights.at, identity)
  paintGround(ground, u, heights.shade(plan.trees))
  const lamp = lampLight(m, plan.masts)
  const beside = identity?.verge ? [m.vergeL.map((v) => v / 20), m.vergeR.map((v) => v / 20)] : [plan.gravelL, plan.gravelR]
  const side = sideStrip(m, line, beside[0], beside[1], lamp)
  const road = new Road(m, u)
  new RoadPaint(road, m, line, u, side, identity?.verge)
  const walls = buildWalls(m, u, side, identity?.walls)
  const kit = buildKit(u, plan.masts, plan.stands, plan.posts)
  let garages = buildGarages(m, u)
  if (garages && !trimGarages(garages, m)) garages = null
  if (garages) lightGarages(garages, u)
  const extra = [buildBridgeUnderside(m, u), garages, buildBanks(m, u, heights.at, plan.clear, identity?.bank), buildFence(m, u, plan)]
  return { f, identity, m, u, line, ground, plan, lamp, side, road, walls, kit, extra }
}

function world(id: string) {
  const { u, ground, plan, lamp, side, road, walls, kit, extra } = build(id)
  return {
    plan: hash(plan.masts, plan.stands, plan.posts, plan.trees, plan.fenceL, plan.fenceR, plan.gravelL, plan.gravelR, lamp),
    road: hash(road.group.children.map((c) => [shape(c), text(c)]), side.image.data),
    walls: hash(walls.map((w) => [shape(w), text(w)])),
    sky: hash(text(buildSky(u, seedOf(id)))),
    ground: hash(shape(ground), text(ground)),
    beside: hash([kit.masts, kit.stands, kit.posts, ...extra].map((o) => [shape(o), text(o)])),
  }
}

const BEFORE: Record<string, ReturnType<typeof world>> = {
  '2023_16': { plan: 'c1fbf07869777a4b', road: '839e83daf440ec2f', walls: 'ce9ccfc15577a1ec', sky: '0aab6196879155bf', ground: '844155150e2e8e39', beside: '7cc95da76f1bfe74' },
  '2025_13': { plan: '3e96a48921c92ce2', road: '762f70b5c29111f1', walls: '6cafcc7d3536a6fc', sky: '3b3b2b27b0412432', ground: 'b92f3ad99851dfcb', beside: 'b8170e38a3ccd7c1' },
  '2025_3': { plan: '5b79e32dbd082ff2', road: '6fb0d1bf2809af4c', walls: '9812f319922d5eb1', sky: '48e92ecb311ab1eb', ground: 'dcfd601868387de7', beside: 'b00f5ed53063f9dd' },
}

describe.skipIf(!ids.length)('every other circuit is as it was', () => {
  it.each(['2023_16', '2025_13', '2025_3'])('builds the same world: %s', (id) => {
    const now = world(id)
    expect(now).toEqual(BEFORE[id])
  })

  it('gives no circuit but Monaco a look of its own', () => {
    expect(ids.filter((id) => identityOf(id))).toEqual(['2025_8'])
  })
})

describe.skipIf(!ids.length)('Monaco', () => {
  const made = () => build('2025_8')

  it('has the road the game drives', () => {
    const f = load('2025_8')
    expect(hash(buildTrack(f.track, f.widths, streetOf('2025_8')) as unknown)).toBe('938f61d2b2b12076')
  })

  it('is put wholly into daylight', () => {
    const w = made()
    const day = w.identity!.day!
    const car = new PlayerCar({ code: 'YOU', number: 7, colour: new THREE.Color(), helmet: new THREE.Color() }, w.m)
    const ghost = new GhostCar('#6ea8ff', w.u, w.m, 'self')
    const effects = new Effects(w.m, w.u)
    const gantry = buildGantry(w.m, 12)
    lightGantry(gantry.group, w.u, w.m)
    const scene = new THREE.Scene()
    scene.add(
      buildSky(w.u, 1), w.ground, w.road.group, ...w.walls, new Signs(w.m, w.line, w.u, w.identity!.boards).mesh, new CoachMarks(w.m, w.u).mesh,
      w.kit.posts, ...w.extra.filter((o): o is THREE.Mesh => !!o), car.group, ghost.group, effects.points, effects.marks,
      new Glow(9, w.u).points, gantry.group,
    )
    const { done, missing } = toDay(scene, day)
    expect(missing).toEqual([])
    expect(done).toEqual(['blob', 'fence', 'garages', 'ghost', 'ground', 'kit', 'marks', 'road', 'signs', 'sky', 'walls'])
    scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material
      if (!(mat instanceof THREE.ShaderMaterial)) return
      expect(mat.fragmentShader).not.toContain(DUSK_GLSL)
      expect(mat.fragmentShader).not.toContain(FOG_GLSL)
    })
  })

  it('keeps the coach readable in the sun', () => {
    const day = identityOf('2025_8')!.day!
    const road = onScreen(dayLightOn(day, [0, 1, 0]).map((l) => l * DAY_ROAD) as Rgb, day.exposure)
    const edge = onScreen(DAY_EDGE, day.exposure)
    for (const [name, colour] of Object.entries(DAY_PAINT)) {
      const paint = onScreen(colour, day.exposure)
      if (name !== 'red') expect(contrast(paint, road), name).toBeGreaterThanOrEqual(3)
      expect(contrast(paint, edge), name).toBeGreaterThanOrEqual(5)
    }
  })

  it('finds every piece of shader its street replaces', () => {
    const { identity, m, u, side } = made()
    const road = new Road(m, u)
    const src = ((road.group.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).fragmentShader
    const paved = driveShader(src, identity!.verge)
    expect(paved.missing).toEqual([])
    expect(paved.text).not.toContain('gravel =')
    const wall = buildWalls(m, u, side)[0].material as THREE.ShaderMaterial
    expect(wallShader(wall.fragmentShader, identity!.walls!).missing).toEqual([])
    const f = load('2025_8')
    const heights = new Heights(buildTerrain(m, u))
    const bank = buildBanks(m, u, heights.at, new Clearance(buildTrack(f.track, f.widths, streetOf('2025_8'))))!
    expect(bankShader((bank.material as THREE.ShaderMaterial).fragmentShader, identity!.bank!).missing).toEqual([])
  })

  it('has its walls where the car is stopped', () => {
    const { m, walls } = made()
    const P = walls[0].geometry.getAttribute('position')
    const clear = new Clearance(m)
    let off = 0
    // Each vertex stands on a wall: its own, or one of another stretch that passes closer still.
    for (let v = 0; v < P.count; v++) if (clear.room(P.getX(v), P.getZ(v)) > 0.05) off++
    expect(off).toBe(0)
  })

  it('has no woods, gravel, stands or masts, and a fence nearly all round', () => {
    const { m, plan, identity } = made()
    expect([plan.trees.length, plan.stands.length, plan.masts.length]).toEqual([0, 0, 0])
    expect(Math.max(...plan.gravelL, ...plan.gravelR)).toBe(0)
    for (const fence of [plan.fenceL, plan.fenceR]) {
      let open = 0
      let has = 0
      for (let i = 0; i < m.n; i++) {
        const s = i * m.step
        if (identity!.tunnels!.some((t) => s >= t.from - 3 && s <= t.to + 3)) continue
        open++
        has += fence[i]
      }
      expect(has / open).toBeGreaterThanOrEqual(0.95)
    }
  })

  it('stands its boards behind the walls', () => {
    const { m, u, line, identity } = made()
    const g = new Signs(m, line, u, identity!.boards).mesh.geometry.getAttribute('position')
    // Walls only: the pit lane is its own matter.
    const clear = new Clearance({ ...m, pit: null })
    const seen = { brake: 0, corner: 0 }
    const bad: string[] = []
    for (let v = 0; v < g.count; v += 4) {
      const wide = Math.hypot(g.getX(v + 1) - g.getX(v), g.getZ(v + 1) - g.getZ(v))
      const kind = Math.abs(wide - identity!.boards!.brake[0]) < 0.01 ? 'brake' : Math.abs(wide - identity!.boards!.corner[0]) < 0.01 ? 'corner' : null
      if (!kind) continue
      seen[kind]++
      // The road under its middle.
      const x = (g.getX(v) + g.getX(v + 1)) / 2
      const z = (g.getZ(v) + g.getZ(v + 1)) / 2
      let near = 0
      for (let i = 1; i < m.n; i++) if (Math.hypot(m.x[i] - x, m.z[i] - z) < Math.hypot(m.x[near] - x, m.z[near] - z)) near = i
      for (let q = 0; q <= 8; q++) {
        const room = clear.room(g.getX(v) + ((g.getX(v + 1) - g.getX(v)) * q) / 8, g.getZ(v) + ((g.getZ(v + 1) - g.getZ(v)) * q) / 8)
        if (room < (kind === 'brake' ? 0 : -0.7)) bad.push(`${kind} at ${Math.round(near * m.step)}: ${room.toFixed(2)} m inside`)
      }
      if (kind === 'corner' && g.getY(v) - m.y[near] < 2.1) bad.push(`corner at ${Math.round(near * m.step)}: ${(g.getY(v) - m.y[near]).toFixed(2)} m up`)
    }
    expect(bad).toEqual([])
    expect(seen.brake).toBeGreaterThan(10)
    expect(seen.corner).toBeGreaterThan(10)
  })
})
