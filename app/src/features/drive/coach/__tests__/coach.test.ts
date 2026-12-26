// @vitest-environment node
// Quick checks. The long one, every road and every kind of pupil, is survey.test.ts.
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CarSim, Coach, CoachCorner, CoachPhase, LoadedTrack } from '../../core/types'
import { createCar, SPEC } from '../../physics'
import { hasTrack, loadTrack as load } from '../../physics/__tests__/autopilot'
import { createCoach } from '../index'
import { drivePupil } from './pupil'

const DATA = resolve(__dirname, '../../../../../public/data/drive')
const DT = 1 / 60
const real = hasTrack('2023_16')
const ids = real ? readdirSync(DATA).filter((x) => /^\d/.test(x)) : []

const loaded = new Map<string, LoadedTrack>()
const loadTrack = (id: string) => loaded.get(id) ?? loaded.set(id, load(id)).get(id)!

/** Signed metres from b to a, the short way round. */
const gap = (a: number, b: number, L: number) => ((((a - b + L / 2) % L) + L) % L) - L / 2

/** Puts the car exactly on the plan at s, at `share` of its speed. */
function place(car: CarSim, t: LoadedTrack, c: Coach, s: number, share = 1) {
  const p = c.plan
  const u = (s % t.model.length) / p.step
  const i = Math.floor(u) % p.n
  const j = (i + 1) % p.n
  car.s = s % t.model.length
  car.v = (p.v[i] + (p.v[j] - p.v[i]) * (u % 1)) * share
  car.ax = ((p.v[j] ** 2 - p.v[i] ** 2) / 2 / p.step) * share * share
  car.lat = p.lat[i]
  car.yaw = t.model.yaw[i]
}

/** One lap at exactly the plan's speeds: every change of phase, and how long the one before it lasted. */
function onPlan(t: LoadedTrack, c: Coach) {
  const L = t.model.length
  const car = createCar(t).car
  const out: { from: CoachPhase; to: CoachPhase; s: number; v: number; held: number; corner: CoachCorner | null }[] = []
  let was: CoachPhase = 'flat'
  let since = 0
  let s = L - 500
  for (let time = 0; s < 2 * L; time += DT) {
    place(car, t, c, s)
    const now = c.update(car, DT)
    if (now.phase !== was) {
      if (s > L) out.push({ from: was, to: now.phase, s: s - L, v: car.v, held: time - since, corner: now.corner })
      was = now.phase
      since = time
    }
    s += car.v * DT
  }
  return out
}

describe.skipIf(!real)('the plan, every road', () => {
  it('stays on the road, can be driven, and names its corners in order', () => {
    expect(ids.length).toBe(36)
    for (const id of ids) {
      const t = loadTrack(id)
      const { plan } = createCoach(t)
      const m = t.model
      expect(plan.n).toBe(m.n)
      for (let i = 0; i < m.n; i++) {
        const j = (i + 1) % m.n
        const room = Math.min(plan.lat[i] + m.halfL[i], m.halfR[i] - plan.lat[i])
        if (room < SPEC.halfWidth) throw new Error(`${id}: ${room.toFixed(2)} m from the edge at ${i * m.step}`)
        const a = (plan.v[j] ** 2 - plan.v[i] ** 2) / 2 / m.step
        if (!(plan.v[i] > 5 && a < 25 && a > -60)) throw new Error(`${id}: ${a.toFixed(1)} m/s2 at ${i * m.step}`)
        if (plan.brake[i] > 0 && plan.throttle[i] > 0) throw new Error(`${id}: both pedals at ${i * m.step}`)
      }
      expect(plan.corners.length).toBeGreaterThan(3)
      expect(new Set(plan.corners.map((c) => c.label)).size).toBe(plan.corners.length)
      plan.corners.forEach((c, i) => {
        const where = `${id} ${c.label}`
        const next = plan.corners[(i + 1) % plan.corners.length]
        expect(gap(c.fullFrom, c.apex, m.length), where).toBeGreaterThan(-0.5)
        expect((next.apex - c.apex + m.length) % m.length, where).toBeGreaterThan(5)
        expect(c.brakeFrom == null, where).toBe(c.brakePeak === 0)
        if (c.brakeFrom != null) expect(gap(c.apex, c.brakeFrom, m.length), where).toBeGreaterThan(5)
      })
    }
  }, 30000)

  it('and the live call name the same braking point, for a car at the plan\'s speed', () => {
    const off: number[] = []
    for (const id of ids) {
      const t = loadTrack(id)
      const c = createCoach(t)
      const calls = onPlan(t, c).filter((x) => x.to === 'brake')
      for (const k of c.plan.corners) {
        if (k.brakeFrom == null) continue
        // The call comes a fifth of a second before the brakes.
        const best = calls.map((x) => gap(x.s + x.v * 0.2, k.brakeFrom!, t.model.length)).sort((a, b) => Math.abs(a) - Math.abs(b))[0]
        off.push(best)
        expect(Math.abs(best), `${id} ${k.label}`).toBeLessThan(15)
      }
    }
    expect(off.length).toBeGreaterThan(300)
  }, 30000)

  it('gives a second real stop inside a group its own corner', () => {
    const labels = createCoach(loadTrack('2025_8')).plan.corners.map((c) => c.label)
    expect(labels).toContain('Turn 3')
    expect(labels).toContain('Turn 4')
  })
})

describe.skipIf(!real)('live advice', () => {
  const t = real ? loadTrack('2023_16') : (null as unknown as LoadedTrack)

  it('goes from ready to brake with nothing in between', () => {
    for (const id of ['2023_16', '2025_8', '2025_18', '2025_11']) {
      const road = loadTrack(id)
      const list = onPlan(road, createCoach(road))
      list.forEach((x, i) => {
        const next = list[i + 1]
        if (x.from === 'ready' && next?.to === 'brake' && x.to !== 'brake') expect(next.held, `${id} ${x.s.toFixed(0)} ready, ${x.to}, brake`).toBeGreaterThan(0.2)
      })
    }
  })

  it('counts down to the brakes in step with the clock, and later for a slower car', () => {
    const c = createCoach(t)
    const k = c.plan.corners.find((q) => q.label === 'Turns 1 and 2')!
    const call = (share: number) => {
      const car = createCar(t).car
      c.reset()
      let last = Infinity
      for (let s = k.brakeFrom! - 250; s < k.apex; s += car.v * DT) {
        place(car, t, c, s, share)
        // Flat out until told otherwise.
        const now = c.update(car, DT)
        if (now.phase === 'brake') return s
        if (Number.isFinite(last) && Number.isFinite(now.brakeInS) && now.brakeInS > 0.1) expect(Math.abs(last - now.brakeInS - DT)).toBeLessThan(0.08)
        last = now.brakeInS
      }
      return Infinity
    }
    const full = call(1)
    expect(call(0.8)).toBeGreaterThan(full + 10)
  })

  it('asks for more brake from someone late, less from someone early', () => {
    const c = createCoach(t)
    const k = c.plan.corners.find((q) => q.label === 'Turns 1 and 2')!
    const ask = (share: number) => {
      const car = createCar(t).car
      c.reset()
      for (let s = k.brakeFrom! - 30; s < k.brakeFrom! + 25; s += car.v * DT) {
        place(car, t, c, s, share)
        c.update(car, DT)
      }
      return c.now.brake
    }
    expect(ask(1.06)).toBeGreaterThan(ask(1) + 0.05)
    expect(ask(0.96)).toBeLessThan(ask(1) - 0.02)
  })

  it('is sensible standing, backwards, on the grass, and with nonsense', () => {
    const c = createCoach(t)
    const phys = createCar(t)
    phys.reset(300, 0, 0)
    for (let i = 0; i < 30; i++) c.update(phys.car, DT)
    expect(c.now.brake).toBe(0)
    expect(c.now.throttle).toBeGreaterThan(0.1)
    phys.reset(300, 0, 40)
    phys.car.yaw += Math.PI
    c.update(phys.car, DT)
    expect(c.now).toMatchObject({ phase: 'turn', brake: 0, brakeInM: Infinity })
    phys.reset(300, 0, 60)
    phys.car.wheels = ['verge', 'verge', 'verge', 'verge']
    c.reset()
    for (let i = 0; i < 30; i++) c.update(phys.car, DT)
    expect(c.now.throttle).toBeLessThan(0.7)
    phys.car.v = NaN
    c.update(phys.car, DT)
    expect(Number.isFinite(c.now.throttle + c.now.brake + c.now.over)).toBe(true)
    c.reset()
    expect(c.now).toMatchObject({ phase: 'flat', corner: null, brake: 0, throttle: 1 })
    expect(c.takeNote()).toBeNull()
  })
})

describe.skipIf(!real)('a pupil who knows only the coach', () => {
  const roads = ['2023_16', '2025_8', '2025_11'].filter(() => real).map((id) => ({ id, t: loadTrack(id) }))

  it.each(roads)('$id: clean, calm, and told "good" for doing as asked', ({ t }) => {
    const r = drivePupil(t)
    expect(r.why).toEqual([])
    expect(r.time).toBeGreaterThan(0)
    expect(r.changes).toBeLessThan(100)
    expect(r.flicker).toBeLessThan(5)
    expect(r.notes.length).toBeGreaterThan(5)
    expect(r.notes.filter((n) => n.kind === 'early-power' || n.kind === 'early-brake' || n.kind === 'late-brake' || n.kind === 'wide')).toEqual([])
    expect(r.notes.filter((n) => n.kind === 'good').length).toBeGreaterThan(r.notes.length * 0.7)
  })

  it.each([1.1, 0.9])('arriving at %f of the speed still gets round', (arrive) => {
    for (const { t } of roads) expect(drivePupil(t, { arrive }).why).toEqual([])
  })

  it('who brakes half a second early is told so', () => {
    const r = drivePupil(roads[0].t, { late: -0.5 })
    expect(r.notes.some((n) => n.kind === 'early-brake')).toBe(true)
    expect(r.notes.every((n) => n.kind !== 'late-brake')).toBe(true)
  })
})
