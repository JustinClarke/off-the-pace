import { describe, expect, it } from 'vitest'
import type { CarSample, PosSample, RaceData, ReplayEngine, TrackData } from '../../core/types'
import { CameraDirector, MOVE_MS, newPose, rigPose } from '../camera'
import { LocalFit, blurClosed, damp, easeInOut, fitFov, wrapAngle, type Motion } from '../math'
import { Field, newCarState, place } from '../motion'
import { buildTrack, calmYawAt, newPathPoint, samplePath, type TrackModel } from '../track'

const trackData = (pts: [number, number, number][], pitLane: number[] | null = null): TrackData => {
  let len = 0
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]
    len += Math.hypot(q[0] - p[0], q[1] - p[1])
  })
  return { centerline: pts.flat(), lengthM: len, rotationDeg: 0, corners: [], pitLane, sectorS: null, drsZones: [] }
}
/** Anticlockwise seen from above, so every corner is a left. */
const oval = (a = 400, b = 90, hill = 0) =>
  trackData(Array.from({ length: 700 }, (_, i) => {
    const t = (i / 700) * Math.PI * 2
    return [a * Math.cos(t), b * Math.sin(t), hill * Math.sin(t)]
  }))
/** Crosses itself once in the middle, both branches at the same recorded height. */
const eight = () =>
  trackData(Array.from({ length: 900 }, (_, i) => {
    const t = (i / 900) * Math.PI * 2
    return [500 * Math.sin(t), 220 * Math.sin(2 * t), 10]
  }))

const edge = (m: TrackModel, i: number, side: 1 | -1, w: ArrayLike<number>) => {
  const lat = side * w[i]
  return [m.x[i] - Math.cos(m.yaw[i]) * lat, m.z[i] + Math.sin(m.yaw[i]) * lat]
}

describe('maths', () => {
  it('blurs a closed signal without moving its mean or making a seam', () => {
    const src = Array.from({ length: 200 }, (_, i) => (i % 7) + (i > 100 ? 5 : 0))
    const out = blurClosed(src, 1, 6)
    const mean = (a: ArrayLike<number>) => Array.from(a).reduce((p, c) => p + c, 0) / a.length
    expect(mean(out)).toBeCloseTo(mean(src), 6)
    expect(Math.abs(out[0] - out[199])).toBeLessThan(0.5)
  })
  it('wraps angles the short way', () => {
    expect(wrapAngle(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2)
    expect(wrapAngle(-Math.PI * 5.5)).toBeCloseTo(Math.PI / 2)
  })
  it('eases the same amount whatever the frame rate', () => {
    let a = 0
    for (let i = 0; i < 60; i++) a = damp(a, 1, 0.3, 1 / 60)
    let b = 0
    for (let i = 0; i < 24; i++) b = damp(b, 1, 0.3, 1 / 24)
    expect(a).toBeCloseTo(b, 6)
  })
  it('widens the view on a tall screen', () => {
    expect(fitFov(56, 1.6, 52)).toBe(56)
    expect(fitFov(56, 0.6, 52)).toBeGreaterThan(70)
  })
})

describe('LocalFit', () => {
  const run = (f: LocalFit, at: number, p: (t: number) => number, v?: (t: number) => number): Motion => {
    const m = { p: 0, v: 0, a: 0 }
    f.begin()
    for (let k = Math.ceil((at - 2) * 4); k <= (at + 2) * 4; k++) f.add(k / 4 - at, p(k / 4), v ? v(k / 4) : null)
    f.solve(m)
    return m
  }
  it('is exact for constant acceleration, between samples too', () => {
    const m = run(new LocalFit(1.25), 10.13, (t) => 3 * t * t, (t) => 6 * t)
    expect(m.p).toBeCloseTo(3 * 10.13 ** 2, 6)
    expect(m.v).toBeCloseTo(60.78, 6)
    expect(m.a).toBeCloseTo(6, 6)
  })
  it('has no step in speed as samples come and go, even with metre-size noise', () => {
    const f = new LocalFit(1.25)
    const noise = (t: number) => 70 * t + Math.sin(t * 91.7) * 1.2
    let last = run(f, 20, noise, () => 70).v
    for (let t = 20; t < 24; t += 1 / 60) {
      const v = run(f, t, noise, () => 70).v
      expect(Math.abs(v - last)).toBeLessThan(0.12)
      last = v
    }
  })
  it('copes with one sample and with none', () => {
    const f = new LocalFit(1)
    const m = { p: 0, v: 9, a: 9 }
    f.begin()
    expect(f.solve(m)).toBe(false)
    f.begin()
    f.add(0.1, 42, null)
    expect(f.solve(m)).toBe(true)
    expect(m).toEqual({ p: 42, v: 0, a: 0 })
  })
})

describe('track ribbon', () => {
  it('is not mirrored: an anticlockwise lap turns left', () => {
    const m = buildTrack(oval())
    expect(m.turn).toBeCloseTo(Math.PI * 2, 3)
    expect(Math.min(...m.k)).toBeGreaterThan(0)
    // North on the map (+y) is away from a camera looking down -Z.
    const top = m.z.indexOf(Math.min(...m.z))
    expect(m.x[top]).toBeCloseTo(0, -1)
  })
  it('never folds over at a hairpin', () => {
    const m = buildTrack(oval(400, 62))
    for (const [side, w] of [[-1, m.vergeL], [1, m.vergeR]] as const)
      for (let i = 0; i < m.n; i++) {
        const j = (i + 1) % m.n
        const [ax, az] = edge(m, i, side, w)
        const [bx, bz] = edge(m, j, side, w)
        expect((bx - ax) * Math.sin(m.yaw[i]) + (bz - az) * Math.cos(m.yaw[i])).toBeGreaterThan(0)
      }
  })
  it('makes room to drive under where a lap crosses itself', () => {
    const m = buildTrack(eight())
    expect(Math.abs(m.turn)).toBeLessThan(0.01)
    let best = Infinity
    let gap = 0
    for (let i = 0; i < m.n; i++)
      for (let j = i + 200; j < m.n - 200; j++) {
        const d = Math.hypot(m.x[i] - m.x[j], m.z[i] - m.z[j])
        if (d < best) {
          best = d
          gap = Math.abs(m.y[i] - m.y[j])
        }
      }
    expect(gap).toBeGreaterThan(5.5)
    expect(m.bridge.some((b) => b > 0)).toBe(true)
  })
  it('turns coarse height steps into a slope', () => {
    const d = oval()
    for (let i = 2; i < d.centerline.length; i += 3) d.centerline[i] = Math.floor(i / 300) % 2 ? 2 : 0
    const m = buildTrack(d)
    for (let i = 1; i < m.n; i++) expect(Math.abs(m.slope[i] - m.slope[i - 1])).toBeLessThan(0.006)
  })
  it('is continuous across the line, with heading that keeps counting', () => {
    const m = buildTrack(oval())
    const a = { ...samplePath(m, m.length - 0.01, newPathPoint()) }
    const b = samplePath(m, m.length + 0.01, newPathPoint())
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.05)
    expect(Math.abs(a.yaw - b.yaw)).toBeLessThan(0.01)
    expect(Math.abs(calmYawAt(m, m.length - 0.01) - calmYawAt(m, m.length + 0.01))).toBeLessThan(0.01)
    expect(samplePath(m, -5, newPathPoint()).yaw).toBeLessThan(b.yaw - 6)
  })
})

/** Cars at constant speed, `gap` metres apart, sampled at 4 Hz with x, y on the line. */
function fakeEngine(track: TrackData, speeds: number[], gap: number, until = 200): ReplayEngine {
  const codes = speeds.map((_, i) => `C${i}`)
  const race = {
    tStart: -10, tEnd: 300, track, laps: [],
    drivers: codes.map((code, i) => ({ code, grid: i + 1 })),
    positions: { hz: 4, n: 1240, drivers: codes, file: '' },
  } as unknown as RaceData
  const pos = (code: string, t: number, out?: PosSample) => {
    const i = codes.indexOf(code)
    if (i < 0 || t < -10 || t > until) return null
    const o = out ?? ({} as PosSample)
    const s = Math.max(0, t) * speeds[i] - i * gap
    const k = ((((s / track.lengthM) % 1) + 1) % 1) * (track.centerline.length / 3)
    const a = Math.floor(k) * 3
    return Object.assign(o, { x: track.centerline[a], y: track.centerline[a + 1], progress: s / track.lengthM, inPit: false, stopped: false })
  }
  return {
    race, pos,
    car: (_c: string, t: number, out?: CarSample) => Object.assign(out ?? ({} as CarSample), { t, speed: speeds[0] * 3.6, brake: false, drs: 0 }),
    loadCar: () => Promise.resolve(),
    trackAt: () => ({ x: 0, y: 0, z: 0, tx: 1, ty: 0, tz: 0 }),
    order: () => [],
    statusAt: () => 'green',
  } as ReplayEngine
}

describe('Field', () => {
  it('keeps cars that share a place on the road side by side', () => {
    const d = oval()
    const f = new Field(fakeEngine(d, [60, 60, 60], 2), buildTrack(d))
    for (let t = 50; t < 55; t += 1 / 30) f.update(t, 1 / 30, 1 / 30, 'C0')
    const [a, b, c] = f.cars
    for (const [p, q] of [[a, b], [b, c], [a, c]]) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(2)
  })
  it('does not draw a car the data no longer has', () => {
    const d = oval()
    const f = new Field(fakeEngine(d, [60], 0, 100), buildTrack(d))
    f.update(99, 0, 0, 'C0')
    expect(f.get('C0')?.active).toBe(true)
    f.update(101, 2, 2, 'C0')
    expect(f.get('C0')?.active).toBe(false)
  })
  it('can show each car at its own moment', () => {
    const d = oval()
    const f = new Field(fakeEngine(d, [60, 60], 0), buildTrack(d), undefined, (code, t) => (code === 'C1' ? t + 10 : t))
    f.update(50, 0, 0, 'C0')
    expect(f.cars[1].dist - f.cars[0].dist).toBeCloseTo(600, 0)
  })
  it('can show one driver twice, each lap in its own lane', () => {
    const d = oval()
    const at = (key: string, t: number) => (key === 'then' ? t : t + 40)
    const f = new Field(fakeEngine(d, [60], 0), buildTrack(d), undefined, at, [{ key: 'now', driver: 'C0', lane: -1.6 }, { key: 'then', driver: 'C0', lane: 1.6 }])
    f.update(10, 0, 0, 'now')
    const [now, then] = f.cars
    expect([now.code, now.driver, then.code, then.driver]).toEqual(['now', 'C0', 'then', 'C0'])
    expect(now.dist - then.dist).toBeCloseTo(2400, 0)
    expect([now.lat, then.lat]).toEqual([-1.6, 1.6])
    expect(f.get('then')).toBe(then)
  })
  it('keeps two lapped laps in their lanes when level', () => {
    const d = oval()
    const f = new Field(fakeEngine(d, [60], 0), buildTrack(d), undefined, undefined, [{ key: 'a', driver: 'C0', lane: -1.6 }, { key: 'b', driver: 'C0', lane: 1.6 }])
    f.update(10, 0, 0, 'a')
    expect(f.cars[0].dist).toBe(f.cars[1].dist)
    expect(f.cars.map((c) => c.lat)).toEqual([-1.6, 1.6])
  })
})

describe('camera', () => {
  const setup = () => {
    const m = buildTrack(oval(300, 210, 12))
    const c = newCarState('A', 0)
    const drive = (t: number) => {
      c.dist = 60 * t
      c.v = 60
      const p = place(m, c.dist, 0, 0, 0, newPathPoint())
      Object.assign(c, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, slope: p.slope, k: p.k, aLat: 3600 * p.k })
    }
    return { m, c, drive }
  }
  it.each(['onboard', 'chase', 'heli'] as const)('%s moves without a step in speed or turn', (view) => {
    const { m, c, drive } = setup()
    const o = newPose()
    const pts: number[][] = []
    for (let i = 0; i < 1200; i++) {
      drive(5 + i / 60)
      rigPose(m, c, view, 0, false, o)
      pts.push([o.x, o.y, o.z, o.yaw, o.roll])
    }
    for (let i = 2; i < pts.length; i++) {
      const jump = Math.hypot(...[0, 1, 2].map((k) => pts[i][k] - 2 * pts[i - 1][k] + pts[i - 2][k])) * 60
      expect(jump).toBeLessThan(2.5) // m/s between frames
      expect(Math.abs(wrapAngle(pts[i][3] - pts[i - 1][3]) - wrapAngle(pts[i - 1][3] - pts[i - 2][3]))).toBeLessThan(0.004)
      expect(Math.abs(pts[i][4] - pts[i - 1][4])).toBeLessThan(0.004)
    }
  })
  it('stays level when motion should be reduced, and leans into a left otherwise', () => {
    const { m, c, drive } = setup()
    drive(3)
    expect(rigPose(m, c, 'onboard', 0, true, newPose()).roll).toBe(0)
    expect(rigPose(m, c, 'onboard', 0, false, newPose()).roll).toBeGreaterThan(0)
  })
  it('glides to a new view and arrives, but cuts to a car far away', () => {
    const { m, c, drive } = setup()
    drive(3)
    const d = new CameraDirector()
    const a = { ...rigPose(m, c, 'onboard', 0, false, newPose()) }
    d.update(a, c, 0)
    const b = rigPose(m, c, 'chase', 0, false, newPose())
    d.move(b, c, false)
    expect(d.moving).toBe(true)
    const mid = { ...d.update(b, c, MOVE_MS / 2000) }
    expect(Math.hypot(mid.x - a.x, mid.z - a.z)).toBeGreaterThan(0.5)
    expect(d.update(b, c, MOVE_MS / 1000)).toEqual(b)
    d.move({ ...b, x: b.x + 1000 }, c, false)
    expect(d.moving).toBe(false)
  })
  it('eases from rest to rest', () => {
    expect(easeInOut(0)).toBe(0)
    expect(easeInOut(1)).toBe(1)
    expect(easeInOut(0.01)).toBeLessThan(0.001)
  })
})
