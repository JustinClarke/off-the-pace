import { describe, expect, it } from 'vitest'
import { Road, type SharedUniforms } from '../../../replay/onboard/road'
import { Ghost } from '../../../replay/onboard/ghost'
import { mod, wrapAngle } from '../../../replay/onboard/math'
import { buildTrack, samplePath, newPathPoint, sampleArray } from '../../../replay/onboard/track'
import type { TrackData } from '../../../replay/core/types'
import type { CarSim } from '../../core/types'
import * as THREE from 'three'
import { DriveCam } from '../camera'
import { GhostCar, ghostRoom, ghostShader, leaningRungs, stand } from '../car'
import { duskUniforms } from '../dusk'
import { Effects } from '../effects'
import { FIRE_AT, Flourish } from '../flourish'
import { groundY, insideWalls, locate } from '../ground'
import { buildLine } from '../line'
import { driveShader } from '../roadPaint'
import { planBrakeBoards } from '../signs'

/** Two 700 m straights joined by half circles of 60 m radius, driven to the left, over a gentle hill. */
function oval() {
  const pts: number[] = []
  const straight = 700
  const R = 60
  const total = straight * 2 + 2 * Math.PI * R
  const count = Math.round(total / 5)
  for (let i = 0; i < count; i++) {
    let s = (i / count) * total
    let x: number
    let y: number
    if (s < straight) [x, y] = [s, 0]
    else if ((s -= straight) < Math.PI * R) [x, y] = [straight + R * Math.sin(s / R), R - R * Math.cos(s / R)]
    else if ((s -= Math.PI * R) < straight) [x, y] = [straight - s, 2 * R]
    else {
      s -= straight
      ;[x, y] = [-R * Math.sin(s / R), R + R * Math.cos(s / R)]
    }
    pts.push(x, y, 8 * Math.sin((i / count) * Math.PI * 2))
  }
  const data = { centerline: pts, lengthM: total, rotationDeg: 0, corners: [{ number: 1, letter: '', s: 790, x: 0, y: 0 }], pitLane: null, sectorS: [], drsZones: [] } as unknown as TrackData
  const model = buildTrack(data, { left: Array(count).fill(5), right: Array(count).fill(7) })
  return { model, data }
}
const { model, data } = oval()
const shared = {
  uAccent: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogK: { value: 0.001 }, uStatus: { value: new THREE.Color() },
} as SharedUniforms

function carAt(s: number, lat: number, turn = 0): CarSim {
  const p = samplePath(model, s, newPathPoint())
  return {
    x: p.x - Math.cos(p.yaw) * lat, y: groundY(model, s, lat), z: p.z + Math.sin(p.yaw) * lat, yaw: p.yaw + turn, pitch: 0, roll: 0, v: 0, vLat: 0, yawRate: 0,
    ax: 0, ay: 0, steer: 0, spin: 0, gear: 3, rpm: 9000, throttle: 0, brake: 0, drsOpen: 0, drsAllowed: false, s, lat, slipFront: 0, slipRear: 0,
    wheels: ['road', 'road', 'road', 'road'], hit: 0,
  }
}
const DT = 1 / 60

describe('the replay code this view edits', () => {
  const road = new Road(model, shared)
  it('still has every line of road shader the driving paint replaces', () => {
    const src = ((road.group.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).fragmentShader
    expect(driveShader(src).missing).toEqual([])
  })
  it('still has the lines of the ghost it changes', () => {
    const mat = (new Ghost('#fff', shared).group.children[1] as THREE.Mesh).material as THREE.ShaderMaterial
    const text = ghostShader(mat.fragmentShader)
    expect(text.match(/uFade/g)).toHaveLength(2)
    expect(text).toContain('mix(0.05, 0.66,')
    expect(text).toContain('horizonAt')
    expect(leaningRungs(mat.vertexShader)).not.toEqual(mat.vertexShader)
  })
  it('puts the road mesh edges exactly halfL and halfR from the centre', () => {
    const p = (road.group.children[0] as THREE.Mesh).geometry.getAttribute('position')
    for (let i = 0; i < model.n; i += 7) {
      for (const [col, want] of [[2, model.halfL[i]], [4, model.halfR[i]]]) {
        const v = i * 7 + col
        expect(Math.hypot(p.getX(v) - model.x[i], p.getZ(v) - model.z[i])).toBeCloseTo(want, 3)
        expect(p.getY(v)).toBeCloseTo(model.y[i], 4)
      }
      // And the ground the car stands on is the drawn verge.
      const verge = i * 7 + 5
      expect(p.getY(verge)).toBeCloseTo(groundY(model, i * model.step, model.vergeR[i] - 1e-3), 2)
    }
  })
})

describe('ground', () => {
  it('finds its way back from world to road', () => {
    const spot = { s: 0, lat: 0 }
    for (const [s, lat] of [[100, 4], [760, -9], [800, 11], [1500, -3]]) {
      const c = carAt(s, lat)
      locate(model, c.x, c.z, s - 6, spot)
      expect(spot.s).toBeCloseTo(s, 1)
      expect(spot.lat).toBeCloseTo(lat, 1)
    }
  })
  it('keeps the wheels on a slope whichever way the car points', () => {
    const m = new THREE.Matrix4()
    for (const turn of [0, 1, Math.PI / 2, 2.5]) {
      const c = carAt(150, 0, turn)
      stand(model, c.x, c.y, c.z, c.s, c.lat, c.yaw, m)
      const wheel = new THREE.Vector3(1.8, 0, 0.81).applyMatrix4(m)
      const at = locate(model, wheel.x, wheel.z, 150, { s: 0, lat: 0 })
      expect(wheel.y).toBeCloseTo(groundY(model, at.s, at.lat), 1)
    }
  })
})

describe('line', () => {
  const line = buildLine(model, null, data.corners)
  it('brakes for the bends and nowhere else', () => {
    expect(line.zones).toHaveLength(2)
    for (const z of line.zones) {
      expect(z.from).toBeLessThan(z.turnIn)
      expect(z.k).toBeGreaterThan(0)
    }
    expect(line.zones.map((z) => z.turnIn).sort((a, b) => a - b)[0]).toBeGreaterThan(660)
  })
  it('stands the boards 150, 100 and 50 m before the turn-in, on the outside', () => {
    const boards = planBrakeBoards(model, line)
    expect(boards.map((b) => b.metres)).toEqual([150, 100, 50, 150, 100, 50])
    for (const b of boards) {
      expect(b.side).toBe(1)
      expect(line.zones.some((z) => Math.abs(mod(z.turnIn - b.s, model.length) - b.metres) < 1e-6)).toBe(true)
    }
  })
})

describe('camera', () => {
  it('holds still while the car is stopped, whatever way it points', () => {
    const cam = new DriveCam(model, 'chase')
    const c = carAt(200, 0)
    cam.update(c, DT, false)
    const h = cam.heading
    for (let i = 0; i < 120; i++) {
      c.yaw += 0.01
      cam.update(c, DT, false)
    }
    expect(cam.heading).toBe(h)
  })
  it('does not swing round when the car reverses', () => {
    const cam = new DriveCam(model, 'chase')
    const c = carAt(300, 0)
    cam.update(c, DT, false)
    const h = cam.heading
    for (let i = 0; i < 240; i++) {
      c.v = -8
      c.x -= Math.sin(c.yaw) * 8 * DT
      c.z -= Math.cos(c.yaw) * 8 * DT
      c.s -= 8 * DT
      cam.update(c, DT, false)
      expect(Math.abs(wrapAngle(cam.heading - h))).toBeLessThan(0.1)
    }
  })
  it('keeps looking where the car is going through a full spin', () => {
    const cam = new DriveCam(model, 'chase')
    const c = carAt(100, 0)
    const travel = c.yaw
    c.v = 50
    cam.update(c, DT, false)
    for (let i = 0; i < 120; i++) {
      const turn = (i / 120) * Math.PI * 2
      c.x += Math.sin(travel) * 50 * DT
      c.z += Math.cos(travel) * 50 * DT
      c.s += 50 * DT
      c.yaw = travel + turn
      c.v = 50 * Math.cos(turn)
      c.vLat = 50 * Math.sin(turn)
      cam.update(c, DT, false)
      expect(cam.cutNow).toBe(false)
      expect(Math.abs(wrapAngle(cam.heading - travel))).toBeLessThan(0.2)
    }
  })
  it('cuts on a reset, and only then', () => {
    const cam = new DriveCam(model, 'chase')
    const c = carAt(100, 0)
    c.v = 80
    cam.update(c, DT, false)
    for (const dt of [DT, 0.1, 0.03]) {
      Object.assign(c, carAt(c.s + 80 * dt, 0), { v: 80 })
      cam.update(c, dt, false)
      expect(cam.cutNow).toBe(false)
    }
    Object.assign(c, carAt(20, 0), { v: 0 })
    cam.update(c, DT, false)
    expect(cam.cutNow).toBe(true)
    expect(wrapAngle(cam.heading - c.yaw)).toBeCloseTo(0, 6)
  })
  it('stays inside the walls and above the ground, wherever the car is thrown', () => {
    for (const mode of ['chase', 'far'] as const) {
      for (const s of [50, 400, 760, 830, 1200]) {
        for (const side of [-1, 1]) {
          for (let turn = -3; turn <= 3; turn += 0.5) {
            const verge = sampleArray(model, side < 0 ? model.vergeL : model.vergeR, s)
            const c = carAt(s, side * (verge - 1), turn)
            const cam = new DriveCam(model, mode)
            const p = cam.update(c, DT, false)
            const at = locate(model, p.x, p.z, s, { s: 0, lat: 0 })
            expect(Math.abs(at.lat - insideWalls(model, at.s, at.lat, 0.4))).toBeLessThan(0.05)
            expect(p.y - groundY(model, at.s, at.lat)).toBeGreaterThan(1.3)
          }
        }
      }
    }
  })
  it('is calm when asked', () => {
    const cam = new DriveCam(model, 'onboard')
    const c = carAt(100, 0)
    c.v = 85
    c.wheels = ['kerb', 'kerb', 'kerb', 'kerb']
    c.hit = 9
    const seen = new Set<string>()
    for (let i = 0; i < 20; i++) seen.add([cam.update(c, 0, true).yaw.toFixed(9), cam.pose.roll, cam.pose.fov].join())
    expect(seen.size).toBe(1)
    expect(cam.pose.roll).toBe(0)
  })
})

describe('ghost', () => {
  const cam = new THREE.PerspectiveCamera(60, 1.6, 0.2, 5000)
  const make = () => new GhostCar('#ffffff', duskUniforms(0, 0.001), model, 'self')
  const settle = (g: GhostCar, gap: number) => {
    const c = carAt(100, 0)
    cam.position.set(c.x - Math.sin(c.yaw) * 6, c.y + 2, c.z - Math.cos(c.yaw) * 6)
    cam.lookAt(c.x + Math.sin(c.yaw) * 9, c.y + 1, c.z + Math.cos(c.yaw) * 9)
    cam.updateMatrixWorld()
    for (let i = 0; i < 120; i++) g.update({ s: 100 + gap, lat: 0, v: 40, brake: false, drs: false }, c, cam, false, DT, 1440, 900)
    return c
  }
  it('is gone where the player is, thin just ahead, and whole further on or beside', () => {
    expect(ghostRoom(0, 0, true)).toBe(0)
    expect(ghostRoom(10, 0, true)).toBeLessThan(0.75)
    expect(ghostRoom(30, 0, true)).toBe(1)
    expect(ghostRoom(8, 5, true)).toBe(1)
    let last = -1
    for (let a = 0; a < 40; a += 0.5) {
      const q = ghostRoom(a, 0, true)
      if (a > 12) expect(q).toBeGreaterThanOrEqual(last)
      last = q
    }
  })
  it('leaves nothing behind when it is taken away', () => {
    const g = make()
    const c = settle(g, 40)
    expect(g.group.visible).toBe(true)
    expect(g.screen.visible).toBe(true)
    g.update(null, c, cam, false, DT, 1440, 900)
    expect(g.group.visible).toBe(false)
    expect(g.screen).toMatchObject({ visible: false, fade: 0, distance: 0 })
  })
  it('changes colour and kind while running', () => {
    const g = make()
    const u = ((g.group.children[1] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms
    g.setColor('#ff0000')
    expect((u.uTone.value as THREE.Color).getHexString()).toBe('ff0000')
    g.setKind('driver')
    expect(u.uSelf.value).toBe(0)
  })
})

describe('the flourish at the line', () => {
  const run = (v: 'best' | 'faster' | 'slower', calm: boolean) => {
    const u = duskUniforms(0, 0.001)
    const fx = new Effects(model, u)
    let fires = 0
    fx.fountain = () => void fires++
    const f = new Flourish(u, model, FIRE_AT.map((q) => ({ x: 0, y: 0, z: 0, yaw: 0, s: q.s, lat: 12 * q.side })))
    f.start(v)
    let top = 0
    let jump = 0
    let was = 0
    for (let i = 0; i < 300; i++) {
      f.update(DT, calm, fx)
      top = Math.max(top, f.level)
      jump = Math.max(jump, Math.abs(f.level - was))
      was = f.level
    }
    return { top, jump, fires, end: u.uFlash.value.w }
  }
  it('is over within five seconds and leaves nothing lit', () => {
    for (const v of ['best', 'faster', 'slower'] as const) for (const calm of [true, false]) expect(run(v, calm).end).toBe(0)
  })
  it('keeps the sparks for a new best, and is quieter for a slower lap', () => {
    expect(run('best', false).fires).toBe(10)
    expect(run('faster', false).fires + run('slower', false).fires).toBe(0)
    expect(run('slower', false).top).toBeLessThan(run('faster', false).top * 0.6)
  })
  it('only swells slowly when calm', () => {
    const q = run('best', true)
    expect(q.fires).toBe(0)
    expect(q.jump).toBeLessThan(0.03)
  })
})
