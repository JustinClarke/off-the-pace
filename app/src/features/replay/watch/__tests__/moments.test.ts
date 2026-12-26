import { describe, expect, it } from 'vitest'
import { makeFixture } from '../../core/__tests__/fixture'
import { createEngine } from '../../core/engine'
import type { Moment } from '../../core/types'
import { LEAD_S, leadIn, momentsFor, nextStop, previousStop } from '../moments'

const { race, positions } = makeFixture()
const engine = createEngine(race, positions)
const at = (t: number, extra: Partial<Moment> = {}): Moment => ({
  id: `m${t}`, t, tEnd: t + 5, lap: 1, kind: 'pass', title: `Test ${t}`, body: '', drivers: [], importance: 3, origin: 'data', ...extra,
})
const walk = (moments: Moment[], from: number, tStart: number, step: typeof nextStop) => {
  const out: number[] = []
  for (let t: number | null = from; out.length < 50 && (t = step(moments, t, tStart)) != null;) out.push(t)
  return out
}

describe('stepping through moments', () => {
  const list = [0, 95, 98, 400, 400, 409, 700].map((t) => at(t))
  it('starts before the event, but never before the race data', () => {
    expect(leadIn(at(100), -60)).toBe(100 - LEAD_S)
    expect(leadIn(at(3), 0)).toBe(0)
  })
  it('always moves forward, takes close moments as one, and ends', () => {
    expect(walk(list, -5, -60, nextStop)).toEqual([87, 392, 401, 692])
  })
  it('is not caught by moments close to a late data start', () => {
    expect(walk([0, 2, 5, 60].map((t) => at(t)), 0, 0, nextStop)).toEqual([52])
  })
  it('goes back to the start of the moment on screen, then to the one before', () => {
    expect(previousStop(list, 410, -60)).toBe(401)
    expect(previousStop(list, 403, -60)).toBe(392)
    expect(walk(list, 750, -60, previousStop)).toEqual([692, 401, 392, 90, -8])
    expect(previousStop([at(0)], 2, 0)).toBeNull()
  })
})

describe('moments for one viewer', () => {
  const finish = at(250, { kind: 'finish', title: 'Test wins', drivers: ['AAA'], importance: 5 })
  const out = at(60, { kind: 'retirement', drivers: ['DDD'], importance: 4 })
  it('keeps the result back until your own car is home', () => {
    expect(momentsFor(engine, [finish], 'AAA')[0].t).toBe(250)
    expect(momentsFor(engine, [finish], 'BBB')[0].t).toBe(engine.finishT('BBB'))
    expect(momentsFor(engine, [finish], 'DDD')[0].t).toBe(250)
  })
  it('stays in time order after that', () => {
    const own = at(engine.finishT('BBB')!, { kind: 'finish', drivers: ['BBB'], importance: 2 })
    expect(momentsFor(engine, [finish, at(255), own], 'BBB').map((m) => m.id)).toEqual(['m255', 'm250', own.id])
  })
  it('waits for the official result where the road says otherwise', () => {
    const turned: Record<string, number> = { AAA: 2, BBB: 1, CCC: 3, DDD: 4 }
    const e = createEngine({ ...race, drivers: race.drivers.map((d) => ({ ...d, finish: turned[d.code] })) }, positions)
    const [m] = momentsFor(e, [finish], 'AAA')
    expect(m.t).toBeGreaterThan(e.officialT)
    expect(e.order(m.t)[0].code).toBe('BBB')
  })
  it('does not say why a car has no data', () => {
    const e = createEngine({ ...race, drivers: race.drivers.map((d) => (d.code === 'DDD' ? { ...d, hasTelemetry: false } : d)) }, positions)
    expect(momentsFor(engine, [out], 'DDD')).toHaveLength(1)
    expect(momentsFor(e, [out], 'DDD')).toHaveLength(0)
  })
  it('does not call a car that took the flag out of the race', () => {
    expect(momentsFor(engine, [at(319, { kind: 'retirement', drivers: ['AAA'], importance: 4 })], 'BBB')).toHaveLength(0)
  })
})
