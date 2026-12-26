// @vitest-environment node
// Steering help: off it is not there, on it helps rough hands and always gives way.
import { describe, expect, it } from 'vitest'
import { lockFor } from '../../input/steering'
import { createCoach } from '../../coach'
import { DEFAULT_ASSISTS, STEP, type Assists, type CarPhysics } from '../../core/types'
import { createCar, SPEC } from '../index'
import { driver, hasTrack, idle, lap, loadTrack, plan, smoothLine } from './autopilot'
import { drive, fingerprint, hands, ORDINARY, type Person } from './human'

const HELP: Assists = { ...DEFAULT_ASSISTS, steerHelp: true }
const BOTH: Assists = { ...HELP, brakeHelp: true }
/** What the help adds, as a share of full lock, + = right. The slot is LEAN in car.ts. */
const lean = (p: CarPhysics) => -(p as unknown as { st: Float64Array }).st[19] / SPEC.lock

const ALL = ['2023_16', '2025_8', '2025_13', '2025_16', '2021_16', '2025_18', '2025_7', '2025_14', '2025_17', '2025_24'].filter(hasTrack)

describe.skipIf(!hasTrack('2023_16'))('steering help', () => {
  // The same number as in help.test.ts: the car without any help.
  it('off: exactly the car without it, also after it has been used', () => {
    const t = loadTrack('2023_16')
    const was = '632f770c05b99cbf'
    expect(fingerprint(createCar(t, { ...DEFAULT_ASSISTS, steerHelp: false }))).toBe(was)
    const p = createCar(t, HELP)
    const on = fingerprint(p)
    expect(on).not.toBe(was)
    expect(fingerprint(p)).toBe(on)
    expect(fingerprint(createCar(t, HELP))).toBe(on)
    p.setAssists(DEFAULT_ASSISTS)
    expect(fingerprint(p)).toBe(was)
  })

  it.each(['2023_16', '2025_8'].filter(hasTrack))('%s: leans towards the line the coach paints', (id) => {
    const t = loadTrack(id)
    const p = createCar(t, HELP) as unknown as { lean: Float64Array }
    expect(Float32Array.from(p.lean)).toEqual(createCoach(t).plan.lat)
  })

  /** Into a bend at a sensible speed on too little lock, until the help is pushing. */
  function underSteered() {
    const t = loadTrack('2023_16')
    const m = t.model
    const pl = plan(m, smoothLine(m), SPEC, 0.85)
    const p = createCar(t, HELP)
    const d = driver(p, pl, SPEC)
    p.reset(500, pl.lat[Math.floor(500 / m.step)], pl.v[Math.floor(500 / m.step)])
    for (let i = 0; i < 240 * 40; i++) {
      if (i % 4 === 0) { d.act(); d.controls.steer *= 0.7 }
      p.step(d.controls)
      if (Math.abs(lean(p)) > 0.06 && Math.abs(d.controls.steer) > 0.1) return { p, c: d.controls }
    }
    throw new Error('never pushed')
  }

  it('adds to what the player does, up to a limit, and lets go at once when they turn the other way', () => {
    const { p, c } = underSteered()
    const was = lean(p)
    expect(Math.sign(was)).toBe(Math.sign(c.steer))
    expect(Math.abs(was)).toBeLessThan(0.31 * lockFor(p.car.v))
    c.steer = -Math.sign(was) * 0.25 * lockFor(p.car.v)
    let ms = 0
    // Pushing the old way still, by more than a tenth of what it was.
    while (lean(p) * Math.sign(was) > Math.abs(was) * 0.1 && ms < 500) { p.step(c); ms += STEP * 1000 }
    console.info(`gone ${ms.toFixed(0)} ms after the wheel is turned the other way`)
    expect(ms).toBeLessThan(40)
  })

  it('is absent when slow, backwards, on the grass and in a slide', () => {
    const t = loadTrack('2023_16')
    const m = t.model
    const c = { ...idle(), throttle: 0.3 }
    for (let s = 100; s < m.length; s += 350) {
      const p = createCar(t, HELP)
      p.reset(s, 0, 10)
      for (let i = 0; i < 30; i++) { p.step(c); expect(lean(p)).toBeCloseTo(0, 6) }
      p.reset(s, 0, 40)
      p.car.yaw += Math.PI
      for (let i = 0; i < 30; i++) { p.step(c); expect(lean(p)).toBeCloseTo(0, 6) }
      const i0 = Math.floor(s / m.step)
      p.reset(s, m.halfR[i0] + 3, 30)
      expect(p.car.wheels).toContain('verge')
      for (let i = 0; i < 30 && p.car.wheels.filter((w) => w === 'verge').length > 1; i++) { p.step(c); expect(lean(p)).toBeCloseTo(0, 6) }
      // Tail out by 14 degrees: the rear is far past its peak.
      p.reset(s, 0, 40)
      p.car.yaw += 0.25
      for (let i = 0; i < 12; i++) { p.step(c); expect(lean(p)).toBeCloseTo(0, 6) }
    }
  })

  it.each(['2023_16', '2025_13', '2025_16', '2025_18'].filter(hasTrack))('%s: a good driver loses nothing, and another line stays another line', (id) => {
    const t = loadTrack(id)
    const m = t.model
    const best = smoothLine(m)
    const go = (line: Float64Array, use: number, a: Assists) => {
      const p = plan(m, line, SPEC, use)
      const r = lap(createCar(t, a), m, p, SPEC, false, false, 1)
      let far = 0
      r.lat.forEach((x, i) => { far += Math.abs(x - p.lat[Math.floor(i / m.step) % m.n]) / r.lat.length })
      return { ...r, far }
    }
    const off = go(best, 0.94, DEFAULT_ASSISTS)
    const on = go(best, 0.94, HELP)
    expect(on.clean && on.off === 0).toBe(true)
    expect(on.time - off.time).toBeLessThan(0.2)
    // Two metres right of everything, all the way round.
    const other = best.map((x, i) => Math.min(m.halfR[i] - 1.6, x + 2))
    const r = go(other, 0.88, HELP)
    console.info(`${id}: good driver ${off.time.toFixed(2)} -> ${on.time.toFixed(2)} s; another line, ${r.far.toFixed(2)} m from it on average`)
    expect(r.clean && r.off === 0).toBe(true)
    expect(r.far).toBeLessThan(0.7)
  }, 20_000)

  it('rough hands leave the road far less often, on pad and keys, with and without brake help', () => {
    const people: [string, Person][] = [
      ['shaky thumb', { ...ORDINARY, shake: 0.2 }], ['late thumb', { ...ORDINARY, delay: 0.27 }],
      ['too little lock', { ...ORDINARY, shake: 0.08, turn: 0.72 }], ['late keys', { ...ORDINARY, keys: true, delay: 0.25 }],
    ]
    const modes: [string, Assists][] = [['none', DEFAULT_ASSISTS], ['steer', HELP], ['both', BOTH]]
    const total = { none: 0, steer: 0, both: 0 } as Record<string, number>
    const time = { none: 0, steer: 0, both: 0 } as Record<string, number>
    const plans = ALL.map((id) => { const t = loadTrack(id); return { t, p: plan(t.model, smoothLine(t.model, 1.7), SPEC, 0.88) } })
    let n = 0
    for (const [name, who] of people) {
      const row = modes.map(([mode, a]) => {
        let offs = 0
        for (const { t, p } of plans) {
          const r = drive(createCar(t, a), t.model, p, SPEC, hands(who.keys), who, 2, undefined, 400)
          offs += r.offs
          time[mode] += r.laps.reduce((x, y) => x + y, 0)
          if (mode === 'none') n += r.laps.length
        }
        total[mode] += offs
        return `${mode} ${(offs / plans.length / 2).toFixed(2)}`
      })
      console.info(`${name}: offs per lap ${row.join(', ')}`)
    }
    console.info(modes.map(([k]) => `${k}: ${total[k]} offs in ${n} laps, mean ${(time[k] / n).toFixed(2)} s`).join('; '))
    expect(total.steer).toBeLessThan(total.none * 0.6)
    expect(total.both).toBeLessThan(total.none * 0.6)
    expect(time.steer).toBeLessThan(time.none)
  }, 60_000)
})
