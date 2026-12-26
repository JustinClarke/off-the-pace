// @vitest-environment node
// Brake help, and ordinary players on real tracks. The players are in human.ts.
import { describe, expect, it } from 'vitest'
import { lockFor } from '../../input/steering'
import { DEFAULT_ASSISTS, STEP, type Assists } from '../../core/types'
import { createCoach } from '../../coach'
import { runUp } from '../../game/session'
import { createCar, SPEC } from '../index'
import { driver, hasTrack, idle, lap, loadTrack, plan, smoothLine } from './autopilot'
import { drive, fingerprint, hands, ORDINARY } from './human'
import { flat } from './road'

const HELP: Assists = { ...DEFAULT_ASSISTS, brakeHelp: true }

describe('brake help off', () => {
  // Bit for bit. If this fails and you meant to change the car, times from before and after are no longer the same game: say so, then
  // put the new value here. A new Node with different Math.sin would also move it.
  it.skipIf(!hasTrack('2023_16'))('is exactly the car without it', () => {
    const t = loadTrack('2023_16')
    const was = '632f770c05b99cbf'
    expect(fingerprint(createCar(t))).toBe(was)
    expect(fingerprint(createCar(t, { ...DEFAULT_ASSISTS, brakeHelp: false }))).toBe(was)
    // Switched on, used, and off again.
    const p = createCar(t, HELP)
    p.reset(350, 0, 75)
    let most = 0
    for (let i = 0; i < 240 * 12; i++) {
      p.step({ ...idle(), throttle: 1 })
      most = Math.max(most, p.car.brake)
    }
    expect(most).toBeGreaterThan(0.5)
    p.setAssists(DEFAULT_ASSISTS)
    expect(fingerprint(p)).toBe(was)
  })
})

describe('brake help on', () => {
  const ids = ['2023_16', '2025_8', '2025_13', '2025_16'].filter(hasTrack)
  it.each(ids)('%s: steering alone gets round, slowly; good braking is left alone', (id) => {
    const t = loadTrack(id)
    const m = t.model
    const line = smoothLine(m)
    const p = plan(m, line, SPEC, 0.94)
    const good = lap(createCar(t), m, p, SPEC, false, false, 1)
    const helped = lap(createCar(t, HELP), m, p, SPEC, false, false, 1)
    expect(helped.time - good.time).toBeLessThan(0.1)
    const middle = plan(m, Float64Array.from({ length: m.n }, (_, i) => (m.halfR[i] - m.halfL[i]) / 2), SPEC, 0.94)
    for (const [name, on, keys] of [['pad', p, false], ['pad, middle of the road', middle, false]] as const) {
      const r = drive(createCar(t, HELP), m, on, SPEC, hands(keys), { ...ORDINARY, keys, flat: true }, 2, undefined, 400)
      console.info(`${id} ${name}: ${r.laps.map((x) => x.toFixed(1)).join(', ')} s against ${good.time.toFixed(1)}; ${r.why.join('; ')}`)
      expect(r.laps.length).toBe(2)
      expect(r.offs).toBe(0)
      expect(r.hits).toBe(0)
      expect(Math.min(...r.laps)).toBeGreaterThan(good.time * 1.03)
    }
  }, 30_000)

  it.skipIf(!ids.length)('is smooth, the same every time, and forgets on reset', () => {
    const t = loadTrack(ids[0])
    const p = createCar(t, HELP)
    const first = fingerprint(p)
    expect(fingerprint(p)).toBe(first)
    expect(fingerprint(createCar(t, HELP))).toBe(first)
    p.reset(350, 0, 75)
    const c = { ...idle(), throttle: 1 }
    let last = 0
    let most = 0
    for (let i = 0; i < 240 * 20; i++) {
      p.step(c)
      expect(Math.abs(p.car.brake - last)).toBeLessThanOrEqual(STEP / 0.1 + 1e-9)
      last = p.car.brake
      most = Math.max(most, last)
    }
    expect(most).toBeGreaterThan(0.5)
  })

  it.skipIf(!ids.length)('never brakes a car going the wrong way, reversing or pulling away', () => {
    const t = loadTrack(ids[0])
    const c = { ...idle(), throttle: 1 }
    for (let s = 0; s < t.model.length; s += 400) {
      const p = createCar(t, HELP)
      p.reset(s, 0, 0)
      const inside = p as unknown as { st: Float64Array }
      p.car.yaw += Math.PI
      for (let i = 0; i < 240; i++) {
        p.step(c)
        expect(p.car.brake).toBe(0)
      }
      expect(p.car.v).toBeGreaterThan(5)
      expect(inside.st.every(Number.isFinite)).toBe(true)
      // Off the grass from rest: as quick as without.
      const at = [createCar(t, HELP), createCar(t)].map((q) => {
        q.reset(s, 1e3, 0)
        for (let i = 0; i < 240 * 1.5; i++) q.step(c)
        return q.car.v
      })
      expect(at[0]).toBeCloseTo(at[1], 6)
    }
  })
})

describe('ordinary players', () => {
  it.skipIf(!hasTrack('2023_16'))('arrow keys get round Suzuka without sawing off the road', () => {
    const t = loadTrack('2023_16')
    const m = t.model
    const p = plan(m, smoothLine(m), SPEC, 0.8)
    const r = drive(createCar(t), m, p, SPEC, hands(true), { ...ORDINARY, keys: true }, 3, undefined, 500)
    console.info(`keys: ${r.laps.map((x) => x.toFixed(1)).join(', ')} s, ${r.offs} offs, ${r.wander.toFixed(2)} m from the line`)
    expect(r.laps.length).toBe(3)
    // It was 30 or so in three laps when a released key straightened the wheels in an instant.
    expect(r.offs).toBeLessThan(6)
    expect(r.wander).toBeLessThan(1.2)
  })

  it('gets off the grass, and off a wall it is facing, on the throttle alone', () => {
    const c = { ...idle(), throttle: 1 }
    const grass = createCar(flat(6, 0, 15))
    grass.reset(1000, 14, 0)
    let t = 0
    while (grass.car.v < 50 / 3.6 && t < 10) { grass.step(c); t += STEP }
    expect(t).toBeLessThan(4.8)
    for (const deg of [30, 60, 90]) {
      const p = createCar(flat(6, 0, 5))
      p.reset(1000, 9, 0)
      p.car.yaw = (-deg * Math.PI) / 180
      t = 0
      while (p.car.lat > 5 && t < 10) {
        c.steer = -lockFor(p.car.v)
        p.step(c)
        t += STEP
      }
      expect(t, `${deg} degrees`).toBeLessThan(6)
    }
  })
})

describe('brake help and the coach', () => {
  it.skipIf(!hasTrack('2023_16'))('at the first corner after a restart the coach speaks first', () => {
    for (const id of ['2023_16', '2025_16', '2025_18', '2025_14'].filter(hasTrack)) {
      const t = loadTrack(id)
      const m = t.model
      const coach = createCoach(t)
      const p = plan(m, Float64Array.from(coach.plan.lat), SPEC, 0.9)
      const phys = createCar(t, HELP)
      const d = driver(phys, p, SPEC)
      const s = m.length - runUp(t)
      const i = Math.floor(s / m.step)
      phys.reset(s, p.lat[i], p.v[i])
      let braked = false
      // Flat out until told: the help must not have touched the car by then.
      for (let k = 0; k < 240 * 30 && !braked; k++) {
        if (k % 4 === 0) {
          braked = coach.update(phys.car, 4 * STEP).phase === 'brake'
          d.act()
        }
        d.controls.throttle = 1
        d.controls.brake = 0
        d.controls.drs = false
        phys.step(d.controls)
        // Counted from the line: some run-ups begin on the way out of the last corner.
        if (!braked && phys.car.s < m.length / 2) expect(phys.car.brake, `${id} at ${phys.car.s.toFixed(0)} m`).toBeLessThan(0.05)
      }
      expect(braked).toBe(true)
    }
  })
})
