// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { clamp } from '../../../replay/onboard/math'
import { newPathPoint, samplePath } from '../../../replay/onboard/track'
import { DEFAULT_ASSISTS, STEP, type Assists, type CarPhysics, type CarSim, type Controls } from '../../core/types'
import { createCar, SPEC } from '../index'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { idle, loadSuzuka, steadyGrip } from './autopilot'
import { flat } from './road'

const OFF: Assists = { traction: 'off', abs: false, stability: false, autoGears: true }
const KMH = 3.6
const run = (p: CarPhysics, c: Controls, seconds: number, each?: (car: CarSim, i: number) => void) => {
  const n = Math.round(seconds / STEP)
  for (let i = 0; i < n; i++) {
    p.step(c)
    each?.(p.car, i)
  }
}
const finite = (c: CarSim) => Object.values(c).every((v) => typeof v !== 'number' || Number.isFinite(v))
const slide = (c: CarSim) => Math.abs(Math.atan2(c.vLat, Math.abs(c.v)))

/** Settle into a corner at v km/h for a second, then do something else. Returns the biggest slide angle, degrees. */
function corner(a: Assists, v: number, then: Partial<Controls>) {
  const p = createCar(flat(), a)
  p.reset(100, 0, v / KMH)
  const ms = v / KMH
  const lock = Math.min(1, ((3.6 * steadyGrip(SPEC, ms)) / ms ** 2 + 0.09) / SPEC.lock)
  const c = idle()
  run(p, c, 1, (car, i) => {
    c.steer = Math.min(1, i / 50) * lock
    c.throttle = clamp(0.3 + (ms - car.v) * 0.5, 0, 1)
  })
  const before = -p.car.yawRate
  Object.assign(c, { throttle: 0, brake: 0 }, then)
  let worst = 0
  let after = 0
  run(p, c, 3, (car, i) => {
    // Stop before standstill, where a held brake would select reverse.
    if (car.v > 0 && car.v < 3) c.brake = 0
    if (Math.hypot(car.v, car.vLat) > 4) worst = Math.max(worst, slide(car))
    if (car.v < 0 && car.vLat !== 0 && Math.hypot(car.v, car.vLat) > 4) worst = Math.PI
    if (i === 60) after = -car.yawRate
  })
  return { slide: (worst * 180) / Math.PI, before, after, car: p.car }
}

describe('straight line', () => {
  it('sits still when parked, on the flat and on a hill, then stays put', () => {
    for (const slope of [0, 0.09]) {
      const p = createCar(flat(10, slope))
      p.reset(500, 1, 0)
      const { x, z, yaw } = p.car
      run(p, idle(), 5, (car) => {
        expect(car.v).toBe(0)
        expect(car.yawRate).toBe(0)
      })
      expect([p.car.x, p.car.z, p.car.yaw]).toEqual([x, z, yaw])
    }
  })

  it('stops without shivering', () => {
    const p = createCar(flat(), OFF)
    p.reset(100, 0, 15)
    const c = idle()
    c.brake = 0.35
    let flips = 0
    let last = 1
    run(p, c, 2.3, (car) => {
      if (car.v < 0) flips++
      expect(car.v).toBeLessThanOrEqual(last === 1 ? 16 : last + 0.02)
      last = car.v
    })
    expect(flips).toBeLessThan(3)
  })

  it('matches real top speeds and acceleration', () => {
    const at = (drs: boolean) => {
      const p = createCar(flat())
      p.reset(100, 0, 100 / KMH)
      const c = { ...idle(), throttle: 1, drs }
      let t250 = 0
      let t300 = 0
      run(p, c, 32, (car, i) => {
        if (!t250 && car.v * KMH >= 250) t250 = i * STEP
        if (!t300 && car.v * KMH >= 300) t300 = i * STEP
        expect(Math.abs(car.x)).toBeLessThan(1e-3)
      })
      return { t250, t300, top: p.car.v * KMH }
    }
    const shut = at(false)
    const open = at(true)
    console.info('100-250, 100-300 km/h, top: shut', shut, 'open', open)
    expect(shut.top).toBeGreaterThan(302)
    expect(shut.top).toBeLessThan(316)
    expect(open.top).toBeGreaterThan(325)
    expect(open.top).toBeLessThan(342)
    expect(open.t300).toBeLessThan(shut.t300)
  })

  it('brakes like the real thing', () => {
    for (const [v, lo, hi] of [[300, 90, 115], [200, 50, 68], [100, 16, 24]]) {
      const p = createCar(flat())
      p.reset(100, 0, v / KMH)
      const c = { ...idle(), brake: 1 }
      let g = 0
      while (p.car.v > 1) {
        p.step(c)
        g = Math.min(g, p.car.ax / 9.81)
      }
      console.info(`brake from ${v}: ${(p.car.s - 100).toFixed(0)} m, ${(-g).toFixed(1)} g`)
      expect(p.car.s - 100).toBeGreaterThan(lo)
      expect(p.car.s - 100).toBeLessThan(hi)
    }
  })

  it('ABS keeps both axles turning in a straight line, engine braking included', () => {
    for (const brake of [0.6, 1]) {
      const p = createCar(flat())
      p.reset(100, 0, 83)
      const c = { ...idle(), brake }
      let worst = 0
      while (p.car.v > 3) {
        p.step(c)
        worst = Math.max(worst, p.car.slipFront, p.car.slipRear)
      }
      expect(worst).toBeLessThan(0.8)
    }
  })

  it('DRS works only in the zone and shuts on the brakes until the button is let go', () => {
    const p = createCar(flat())
    p.reset(8900, 0, 70)
    const c = { ...idle(), throttle: 1, drs: true }
    run(p, c, 0.5)
    expect(p.car.drsOpen).toBe(1)
    c.brake = 0.5
    run(p, c, 0.2)
    expect(p.car.drsOpen).toBe(0)
    c.brake = 0
    run(p, c, 0.3)
    expect(p.car.drsOpen).toBe(0)
    c.drs = false
    run(p, c, 0.02)
    c.drs = true
    run(p, c, 0.2)
    expect(p.car.drsOpen).toBeGreaterThan(0.5)
    run(p, c, 1.5)
    expect(p.car.drsAllowed).toBe(false)
    expect(p.car.drsOpen).toBe(0)
  })

  it('manual gears: one press is one gear, over-revving is refused', () => {
    const p = createCar(flat(), { ...DEFAULT_ASSISTS, autoGears: false })
    p.reset(100, 0, 60)
    const g = p.car.gear
    const c = { ...idle(), throttle: 0.5, shiftUp: true }
    run(p, c, 4 * STEP)
    expect(p.car.gear).toBe(g + 1)
    c.shiftUp = false
    run(p, c, STEP)
    for (let i = 0; i < 8; i++) {
      c.shiftDown = true
      run(p, c, 4 * STEP)
      c.shiftDown = false
      run(p, c, 4 * STEP)
    }
    expect(p.car.gear).toBeGreaterThan(3)
    expect(p.car.rpm).toBeLessThan(13000)
  })
})

describe('steering', () => {
  it('right stick turns the car right in the world', () => {
    const p = createCar(flat())
    p.reset(100, 0, 40)
    const c = { ...idle(), steer: 0.4, throttle: 0.3 }
    run(p, c, 0.5)
    // Right of a car at yaw 0 (looking along +Z) is -X.
    expect(p.car.x).toBeLessThan(-0.5)
    expect(p.car.lat).toBeGreaterThan(0.5)
    expect(p.car.yaw).toBeLessThan(0)
    expect(p.car.yawRate).toBeLessThan(0)
    expect(p.car.steer).toBeLessThan(0)
    expect(p.car.ay).toBeGreaterThan(5)
    expect(p.car.roll).toBeGreaterThan(0)
  })

  it('step steer settles at 100, 200 and 300 km/h, aids on and off', () => {
    for (const a of [DEFAULT_ASSISTS, OFF]) for (const v of [100, 200, 300]) for (const steer of [0.2, 0.5, 1]) {
      const p = createCar(flat(), a)
      p.reset(100, 0, v / KMH)
      const c = { ...idle(), steer }
      const late: number[] = []
      let most = 0
      run(p, c, 1.5, (car, i) => {
        c.throttle = clamp(0.5 + v / KMH - car.v, 0, 1)
        most = Math.max(most, car.ay)
        if (i > 240) late.push(car.yawRate)
      })
      const wobble = Math.max(...late) - Math.min(...late)
      expect(slide(p.car)).toBeLessThan(0.14)
      expect(wobble).toBeLessThan(0.12)
      expect(most).toBeLessThan(steadyGrip(SPEC, v / KMH) * 1.08)
    }
  })

  it('a full-stick jab at speed: quick to answer, little overshoot', () => {
    for (const v of [200, 300]) {
      const p = createCar(flat())
      p.reset(100, 0, v / KMH)
      const c = { ...idle(), steer: 1 }
      const yaw: number[] = []
      const ay: number[] = []
      run(p, c, 1, (car) => {
        c.throttle = clamp(0.5 + v / KMH - car.v, 0, 1)
        yaw.push(-car.yawRate)
        ay.push(car.ay)
      })
      const end = yaw[yaw.length - 1]
      const late = ay.findIndex((a) => a > 0.9 * ay[ay.length - 1]) * STEP
      console.info(`jab at ${v}: overshoot ${((Math.max(...yaw) / end - 1) * 100).toFixed(0)}%, 90% of the grip after ${late.toFixed(3)} s`)
      expect(Math.max(...yaw) / end).toBeLessThan(1.3)
      expect(late).toBeLessThan(0.15)
    }
  })

  it('full throttle out of a corner: safe with the aids, a spin without', () => {
    for (const v of [70, 100, 140, 200]) {
      const on = corner(DEFAULT_ASSISTS, v, { throttle: 1 })
      const off = corner(OFF, v, { throttle: 1 })
      expect(on.slide).toBeLessThan(10)
      expect(on.car.v * KMH).toBeGreaterThan(v)
      console.info(`full throttle at ${v} km/h: slide ${on.slide.toFixed(0)} deg with aids, ${off.slide.toFixed(0)} without`)
      // The faster, the more grip for the same engine: a spin, then a big slide, then nothing.
      if (v <= 100) expect(off.slide).toBeGreaterThan(90)
      else if (v < 150) expect(off.slide).toBeGreaterThan(20)
    }
  })

  it('lifting or braking mid-corner never spins it with the aids on', () => {
    for (const v of [70, 120, 200, 280]) {
      for (const then of [{ throttle: 0 }, { brake: 0.4 }, { brake: 1 }]) expect(corner(DEFAULT_ASSISTS, v, then).slide).toBeLessThan(14)
    }
  })
})

describe('suzuka', () => {
  const { t } = loadSuzuka()
  const m = t.model

  it('reset is exact everywhere, on both levels of the crossing', () => {
    const p = createCar(t)
    const q = newPathPoint()
    for (let s = 0; s < m.length; s += 7.3) for (const lat of [-3, 0, 2.5]) {
      p.reset(s, lat, 30)
      samplePath(m, s, q)
      expect(p.car.s).toBe(s)
      expect(p.car.lat).toBe(lat)
      expect(p.car.x).toBeCloseTo(q.x - Math.cos(q.yaw) * lat, 9)
      expect(p.car.z).toBeCloseTo(q.z + Math.sin(q.yaw) * lat, 9)
      expect(p.car.y).toBeCloseTo(q.y, 6)
      p.step(idle())
      const d = p.car.s - s - 30 * STEP
      expect(Math.abs(d)).toBeLessThan(0.05)
    }
    p.reset(-10, 0, 0)
    expect(p.car.s).toBeCloseTo(m.length - 10, 9)
    p.reset(m.length, 0, 0)
    expect(p.car.s).toBe(0)
  })

  it('random driving: no NaN, never through a wall, never on the wrong level', () => {
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const q = newPathPoint()
    for (let game = 0; game < 60; game++) {
      const a: Assists = { traction: (['off', 'low', 'high'] as const)[game % 3], abs: game % 2 === 0, stability: game % 4 < 2, autoGears: game % 5 > 0 }
      const p = createCar(t, a)
      // A third of the games start at the crossing.
      const near = game % 3 === 0 ? crossing(m)[game % 2] - 40 : rnd() * m.length
      p.reset(near, (rnd() - 0.5) * 6, rnd() * 95)
      const c = idle()
      let last = p.car.s
      let y = p.car.y
      for (let i = 0; i < 240 * 20; i++) {
        if (i % 30 === 0) {
          c.steer = rnd() < 0.1 ? NaN : (rnd() * 2 - 1) * (rnd() < 0.5 ? 1 : 0.15)
          c.throttle = rnd() < 0.7 ? 1 : rnd()
          c.brake = rnd() < 0.25 ? rnd() * 1.5 : 0
          c.drs = rnd() < 0.5
          c.shiftUp = rnd() < 0.3
          c.shiftDown = rnd() < 0.3
          if (rnd() < 0.02) c.throttle = Infinity
        }
        p.step(c)
        const car = p.car
        if (!finite(car)) throw new Error(`not finite in game ${game}, step ${i}`)
        let ds = Math.abs(car.s - last)
        ds = Math.min(ds, m.length - ds)
        if (ds > 3.6) throw new Error(`s jumped ${ds} at ${car.s}`)
        if (Math.abs(car.y - y) > 0.25) throw new Error(`level jumped at ${car.s}: ${y} to ${car.y}`)
        last = car.s
        y = car.y
        samplePath(m, car.s, q)
        const f = car.s / m.step
        const j = Math.floor(f) % m.n
        const wall = Math.max(m[car.lat > 0 ? 'vergeR' : 'vergeL'][j], m[car.lat > 0 ? 'vergeR' : 'vergeL'][(j + 1) % m.n])
        if (Math.abs(car.lat) > wall) throw new Error(`through the wall at ${car.s}: ${car.lat} of ${wall}`)
        // Position and (s, lat) must tell the same story.
        if (Math.hypot(car.x - (q.x - Math.cos(q.yaw) * car.lat), car.z - (q.z + Math.sin(q.yaw) * car.lat)) > 0.05) throw new Error(`lost at ${car.s}`)
      }
    }
  }, 60_000)

  it('costs little', () => {
    const p = createCar(t)
    p.reset(0, 0, 60)
    const c = { ...idle(), throttle: 0.4, steer: 0.02 }
    run(p, c, 20)
    const n = 200_000
    const a = performance.now()
    for (let i = 0; i < n; i++) p.step(c)
    const us = ((performance.now() - a) * 1000) / n
    console.info(`${us.toFixed(2)} microseconds a step`)
    expect(us).toBeLessThan(15)
  })

  it('is deterministic', () => {
    const go = () => {
      const p = createCar(t)
      p.reset(1000, 0, 50)
      const c = idle()
      run(p, c, 10, (_, i) => {
        c.steer = Math.sin(i / 90) * 0.4
        c.throttle = 0.7
      })
      return JSON.stringify(p.car)
    }
    expect(go()).toBe(go())
  })
})

/** The two s values where the lap crosses itself. */
function crossing(m: { n: number; step: number; x: Float32Array; z: Float32Array }): [number, number] {
  let best = Infinity
  let out: [number, number] = [0, 0]
  for (let i = 0; i < m.n; i += 2) for (let j = i + 200; j < m.n - (i < 200 ? 200 : 0); j += 2) {
    const d = (m.x[i] - m.x[j]) ** 2 + (m.z[i] - m.z[j]) ** 2
    if (d < best) {
      best = d
      out = [i * m.step, j * m.step]
    }
  }
  return out
}

describe('walls', () => {
  it('at any angle and speed: held, slowed by the angle, and there is a way out', () => {
    const rows: string[] = []
    for (const v of [20, 100, 200, 340]) for (const deg of [2, 5, 10, 20, 45, 70, 90, 135]) for (const side of [1, -1]) {
      const t = flat(8, 0, 6)
      const p = createCar(t)
      p.reset(2000, side * 10, v / KMH)
      // Turned by hand: the contract has no other way to start at an angle.
      p.car.yaw = (-side * deg * Math.PI) / 180
      const turned = p as unknown as { st: Float64Array }
      turned.st[0] = (Math.sin(p.car.yaw) * v) / KMH
      turned.st[1] = (Math.cos(p.car.yaw) * v) / KMH
      let hit = 0
      let before = v
      let speed = 0
      let gone = 0
      run(p, idle(), 3, (car) => {
        expect(finite(car)).toBe(true)
        expect(Math.abs(car.lat)).toBeLessThan(14)
        const now = Math.hypot(car.v, car.vLat) * KMH
        if (car.hit > 0 && hit === 0) gone = 1
        else if (gone === 0) before = now
        // Half a second on: the nose hits first, then the tail.
        if (gone > 0 && gone++ === 120) speed = now
        hit = Math.max(hit, car.hit)
      })
      if (side === 1) rows.push(`${v} km/h at ${deg} deg: hit ${hit.toFixed(1)} m/s, ${before.toFixed(0)} then ${speed.toFixed(0)} km/h`)
      if (v >= 200 && deg <= 5) expect(speed).toBeGreaterThan(before * 0.65)
      if (v >= 100 && deg === 90) {
        expect(hit).toBeGreaterThan(v / KMH / 2)
        expect(speed).toBeLessThan(v * 0.5)
      }
      // Way out: back up, steer, drive on.
      const c = idle()
      run(p, c, 3, (_, i) => {
        c.brake = i > 60 ? 1 : 0
      })
      c.brake = 0
      const off = () => clamp(p.car.lat * 0.12 + Math.sin(p.car.yaw) * -1.5, -1, 1)
      const from = p.car.s
      run(p, c, 12, (car) => {
        c.throttle = car.v > 25 ? 0 : 0.8
        c.steer = clamp(-off(), -1, 1) * (Math.cos(car.yaw) < 0 ? -1 : 1)
      })
      expect(Math.abs(p.car.s - from), `${v} km/h ${deg} deg ${side}`).toBeGreaterThan(20)
    }
    console.info(rows.join('\n'))
  })

  it('leaning on the wall does not stick', () => {
    const p = createCar(flat(8, 0, 4))
    p.reset(1000, 9, 60)
    const c = { ...idle(), throttle: 1, steer: 0.15 }
    run(p, c, 4)
    expect(p.car.v * KMH).toBeGreaterThan(80)
    c.steer = -0.3
    run(p, c, 1.5)
    expect(p.car.lat).toBeLessThan(9)
  })

  it('verge: slow, but you can drive back', () => {
    const p = createCar(flat(6, 0, 15))
    p.reset(1000, 13, 0)
    expect(p.car.wheels).toEqual(['verge', 'verge', 'verge', 'verge'])
    const c = { ...idle(), throttle: 1, steer: -0.3 }
    run(p, c, 6, (car) => {
      c.steer = clamp(-0.12 * car.lat - 1.2 * Math.sin(-car.yaw), -0.6, 0.6)
    })
    expect(Math.abs(p.car.lat)).toBeLessThan(6)
    expect(p.car.v).toBeGreaterThan(10)
    const q = createCar(flat(6, 0, 15))
    q.reset(1000, 13, 60)
    run(q, idle(), 2)
    expect(q.car.v).toBeLessThan(53)
  })

  it('brake held at standstill selects reverse, throttle leaves it', () => {
    const p = createCar(flat())
    p.reset(1000, 0, 0)
    const c = { ...idle(), brake: 1 }
    run(p, c, 3)
    expect(p.car.gear).toBe(-1)
    expect(p.car.v).toBeLessThan(-4)
    expect(p.car.v).toBeGreaterThan(-SPEC.reverseSpeed - 1)
    c.brake = 0
    c.throttle = 1
    run(p, c, 3)
    expect(p.car.gear).toBeGreaterThan(0)
    expect(p.car.v).toBeGreaterThan(5)
  })
})

it('the data these tests lean on is there', () => {
  expect(existsSync(resolve(__dirname, '../../../../../public/data/replay/2023_16/race.json'))).toBe(true)
})
