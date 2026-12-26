// The coach's paint and marks, on every exported track, with the real plan and the real advice.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mod } from '../../../replay/onboard/math'
import { buildTrack, newPathPoint, sampleArray, samplePath, type TrackModel } from '../../../replay/onboard/track'
import { createCoach } from '../../coach'
import type { CarSim, Coach, CoachCorner, CoachNow, CoachPlan, DriveTrackFile } from '../../core/types'
import { CoachLive, LEAD_S, besideRoad, lineOfPlan, paintPlan, planMarks } from '../coachLine'
import { worldAt } from '../ground'
import { buildLine } from '../line'
import { planBrakeBoards, planCornerBoards } from '../signs'

const DIR = resolve(__dirname, '../../../../../public/data/drive')
const ids = existsSync(DIR) ? readdirSync(DIR).filter((d) => existsSync(`${DIR}/${d}/track.json`)) : []
const DT = 1 / 60

const made = new Map<string, { m: TrackModel; f: DriveTrackFile; coach: Coach }>()
function get(id: string) {
  let q = made.get(id)
  if (!q) {
    const f = JSON.parse(readFileSync(`${DIR}/${id}/track.json`, 'utf8')) as DriveTrackFile
    const m = buildTrack(f.track, f.widths)
    made.set(id, (q = { m, f, coach: createCoach({ file: f, model: m }) }))
  }
  return q
}

/**
 * Metres outside the nearest road edge; negative = on the road. Within 400 m of lap either way: a mark is only ever drawn for a
 * car within 150 m of it, and in Baku two straights lie so close that one's wall stands over the other's edge.
 */
function outside(m: TrackModel, s: number, x: number, z: number): number {
  let best = 99
  for (let i = 0; i < m.n; i++) {
    const dx = x - m.x[i]
    const dz = z - m.z[i]
    if (Math.abs(dx) > 30 || Math.abs(dz) > 30 || Math.abs(mod(i * m.step - s + m.length / 2, m.length) - m.length / 2) > 400) continue
    if (Math.abs(dx * Math.sin(m.yaw[i]) + dz * Math.cos(m.yaw[i])) > m.step) continue
    const lat = -dx * Math.cos(m.yaw[i]) + dz * Math.sin(m.yaw[i])
    best = Math.min(best, lat > 0 ? lat - m.halfR[i] : -lat - m.halfL[i])
  }
  return best
}

/** A lap at the plan's speed times `pace`, as smooth as a car. */
function lap(id: string, pace: number, each: (l: CoachLive, now: Readonly<CoachNow>, s: number, v: number) => void) {
  const { m, coach } = get(id)
  const { plan } = coach
  coach.reset()
  const live = new CoachLive(plan, m.length)
  const at = newPathPoint()
  const car = { v: 0, vLat: 0, s: 0, lat: 0, yaw: 0, ax: 0, ay: 0, wheels: ['road', 'road', 'road', 'road'] } as unknown as CarSim
  let v = sampleArray(m, plan.v, 0) * pace
  for (let s = 0, n = 0; s < m.length && n < 20000; n++) {
    const was = v
    const want = Math.min(94, sampleArray(m, plan.v, s) * pace)
    v += Math.max(-55 * DT, Math.min(14 * DT, want - v))
    s += v * DT
    samplePath(m, s, at)
    Object.assign(car, { s: mod(s, m.length), v, lat: sampleArray(m, plan.lat, s), yaw: at.yaw, ax: (v - was) / DT, ay: v * v * at.k })
    const now = coach.update(car, DT)
    live.update(now, car.s, v, DT, n === 0)
    each(live, now, car.s, v)
  }
}

describe.skipIf(!ids.length)('the coach on the road', () => {
  it.each(ids)('paints what the plan says: %s', (id) => {
    const { m, coach: { plan } } = get(id)
    const p = paintPlan(m, plan)
    for (let i = 0; i < m.n; i++) {
      expect(Number.isFinite(p.lat[i] + p.slow[i] + p.power[i] + p.exit[i])).toBe(true)
      expect(p.lat[i]).toBeGreaterThan(-m.halfL[i])
      expect(p.lat[i]).toBeLessThan(m.halfR[i])
      if (p.slow[i] > 0) expect(p.slow[i]).toBeCloseTo(plan.brake[i], 1)
      // Never red and green at once.
      if (p.slow[i] > 0.12) expect(p.exit[i]).toBeLessThan(0.01)
    }
    for (const c of plan.corners) if (c.brakeFrom !== null) {
      let most = 0
      for (let d = 0; d < mod(c.apex - c.brakeFrom, m.length); d += m.step) most = Math.max(most, p.slow[Math.round(mod(c.brakeFrom + d, m.length) / m.step) % m.n])
      expect(most, c.label).toBeGreaterThan(c.brakePeak * 0.8)
    }
  })

  it.each(ids)('stands every mark off the road and inside the walls: %s', (id) => {
    const { m, coach: { plan } } = get(id)
    const q = newPathPoint()
    const bad: string[] = []
    const check = (what: string, s: number, lat: number) => {
      worldAt(m, s, lat, q)
      const o = outside(m, s, q.x, q.z)
      if (o < 0.1) bad.push(`${what} at ${Math.round(s)}: ${o.toFixed(2)} m from the road`)
      const verge = sampleArray(m, lat < 0 ? m.vergeL : m.vergeR, s)
      if (Math.abs(lat) > verge) bad.push(`${what} at ${Math.round(s)}: behind the wall`)
    }
    const marks = planMarks(m, plan)
    for (const k of marks) check(k.kind, k.s, k.lat)
    // The braking posts can be anywhere: they follow the player's speed.
    for (let s = 0; s < m.length; s += 25) for (const side of [-1, 1] as const) check('post', s, besideRoad(m, s, side))
    expect(bad.slice(0, 5)).toEqual([])
    expect(marks.filter((k) => k.kind === 'turn').length).toBe(plan.corners.filter((c) => c.brakeFrom !== null).length)
    expect(marks.some((k) => k.kind === 'apex')).toBe(true)
    // In driving order: turn in, touch, run out.
    plan.corners.forEach((c, i) => {
      const own = marks.filter((k) => k.corner === i)
      const from = own[0]?.s ?? 0
      for (let j = 1; j < own.length; j++) expect(mod(own[j].s - from, m.length), c.label).toBeGreaterThanOrEqual(mod(own[j - 1].s - from, m.length))
    })
  })

  it.each(ids)('has the boards say the same: %s', (id) => {
    const { m, f, coach: { plan } } = get(id)
    const line = lineOfPlan(m, buildLine(m, f.racingLine, f.track.corners), plan)
    for (const b of planBrakeBoards(m, line)) {
      const c = plan.corners.find((c) => c.brakeFrom !== null && Math.abs(mod(c.turnIn - b.s, m.length) - b.metres) < 0.01)
      expect(c, `${b.metres} at ${Math.round(b.s)}`).toBeDefined()
      expect(b.side).toBe(c!.side === 'left' ? 1 : -1)
      for (const o of plan.corners) if (o !== c && o.brakeFrom !== null) expect(mod(b.s - o.brakeFrom, m.length)).toBeGreaterThanOrEqual(mod(o.fullFrom - o.brakeFrom, m.length))
    }
    const spots = planCornerBoards(m, line)
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => {
      if (a.side === b.side) expect(Math.abs(mod(a.s - b.s + m.length / 2, m.length) - m.length / 2)).toBeGreaterThan(6)
    }))
  })

  it.each(ids)('glides, and agrees with the coach: %s', (id) => {
    for (const pace of [0.85, 1, 1.1]) {
      let gain = 0
      let from = 0
      let count = 0
      let swap = 1
      let corner: CoachCorner | null = null
      let first = true
      lap(id, pace, (l, now, s, v) => {
        for (const x of [l.on, l.from, l.planned, l.end, l.gain, l.peak, l.lead, l.count, l.boost]) if (!Number.isFinite(x)) throw new Error(`not a number at ${s}`)
        const where = `pace ${pace}, s ${Math.round(s)}`
        if (!first && l.corner === corner) {
          if (Math.abs(l.gain - gain) > 0.25) expect(l.gain, where).toBeCloseTo(gain, 1)
          if (Math.abs(l.count - count) > 0.3) expect(l.count, where).toBeCloseTo(count, 1)
          // The braking point, where it can be seen, does not jump about the road.
          const moved = Math.abs(l.from - (from - v * DT))
          if (from > 12 && l.from > 12 && l.gain > 0.5 && moved > 3) expect(moved, where).toBeLessThan(3)
        }
        expect(l.gain).toBeLessThanOrEqual(1.7)
        // Settled advice is what is painted.
        if (now.phase === 'ready' && l.swap === 1 && swap === 1 && l.gain > 0.95) expect(Math.abs(l.from - now.brakeInM), where).toBeLessThan(20)
        first = false
        ;({ gain, from, count, corner, swap } = l)
      })
    }
  }, 20000)
})

describe('the live part', () => {
  const corner: CoachCorner = { label: 'Turn 1', side: 'left', brakeFrom: 500, turnIn: 580, apex: 620, fullFrom: 680, speed: 30, gear: 3, brakePeak: 0.8 }
  const n = 1000
  const plan: CoachPlan = {
    n, step: 2, lat: new Float32Array(n), v: new Float32Array(n).fill(80),
    brake: Float32Array.from({ length: n }, (_, i) => (i >= 250 && i < 290 ? 0.8 : i >= 290 && i < 310 ? 0.8 * (1 - (i - 290) / 20) : 0)), throttle: new Float32Array(n).fill(1), corners: [corner],
  }
  const say = (o: Partial<CoachNow>): CoachNow => ({ phase: 'ready', corner, brakeInM: Infinity, brakeInS: Infinity, brake: 0, throttle: 1, target: 30, over: -5, ...o })
  const settle = (l: CoachLive, now: CoachNow | null, s: number, v = 80) => { for (let i = 0; i < 90; i++) l.update(now, s, v, DT, false) }

  it('brakes where the coach says, not where the plan did', () => {
    const l = new CoachLive(plan, 2000)
    settle(l, say({ brakeInM: 130, brakeInS: 1.6 }), 400)
    expect(l.from).toBeCloseTo(130, 0)
    expect(l.planned).toBeCloseTo(114, 0)
    expect(l.count).toBeCloseTo(1 - 1.6 / LEAD_S, 1)
  })
  it('goes away when the car is slow enough and comes back stronger when it is not', () => {
    const l = new CoachLive(plan, 2000)
    settle(l, say({ phase: 'brake', brakeInM: 0, brakeInS: 0, brake: 0.8 }), 550)
    expect(l.gain).toBeCloseTo(1, 1)
    settle(l, say({ phase: 'turn' }), 550)
    expect(l.gain).toBeLessThan(0.02)
    settle(l, say({ phase: 'brake', brakeInM: 0, brakeInS: 0, brake: 1, over: 8 }), 550)
    expect(l.gain).toBeGreaterThan(1.3)
  })
  it('says nothing without advice', () => {
    const l = new CoachLive(plan, 2000)
    settle(l, say({ brakeInM: 100, brakeInS: 1.2 }), 400)
    expect(l.on).toBeGreaterThan(0.99)
    settle(l, null, 400)
    expect(l.on).toBeLessThan(0.01)
  })
  it('reaches over the start line', () => {
    const c = { ...corner, brakeFrom: 60, turnIn: 140, apex: 180, fullFrom: 240 }
    const l = new CoachLive({ ...plan, corners: [c] }, 2000)
    settle(l, say({ corner: c, brakeInM: 100, brakeInS: 1.2 }), 1950)
    expect(l.from).toBeCloseTo(100, 0)
    expect(l.end).toBeGreaterThan(200)
  })
})
