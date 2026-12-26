import { describe, expect, it, vi } from 'vitest'
import { createClock } from '../../core/clock'
import { createEngine } from '../../core/engine'
import type { Moment, OrderRow } from '../../core/types'
import { makeFixture } from '../../core/__tests__/fixture'
import { createLive, createSmoother, gapTrend, revealT, steady } from '../live'
import { createSync } from '../sync'

const { race, positions } = makeFixture()
const engine = createEngine(race, positions)
const rowsOf = (...codes: string[]) => codes.map((code, i) => ({ code, pos: i + 1, retired: false }) as OrderRow)

describe('steady order', () => {
  it('ignores a swap that is within a car length or so', () => {
    const at: Record<string, number> = { A: 1.5, B: 1.501 }
    expect(steady(['A', 'B'], rowsOf('B', 'A'), (c) => at[c], 1000).map((r) => r.code)).toEqual(['A', 'B'])
  })
  it('takes a clear pass', () => {
    const at: Record<string, number> = { A: 1.5, B: 1.51 }
    expect(steady(['A', 'B'], rowsOf('B', 'A'), (c) => at[c], 1000).map((r) => r.code)).toEqual(['B', 'A'])
  })
})

describe('gap trend', () => {
  it('is the change since the same point a lap ago', () => expect(gapTrend(engine, 'BBB', 'AAA', 90)!).toBeCloseTo(1, 1))
  it('says nothing on lap 1 or behind a safety car', () => {
    expect(gapTrend(engine, 'BBB', 'AAA', 40)).toBeNull()
    expect(gapTrend(engine, 'BBB', 'AAA', 120)).toBeNull()
  })
})

describe('spoilers', () => {
  const pit = { id: 'p', t: 100, tEnd: 160, kind: 'pit', drivers: ['AAA'] } as Moment
  it('holds back a pit stop’s result until the car is out', () => {
    const e = createEngine({ ...race, pits: [{ d: 'AAA', lap: 2, tIn: 104, tOut: 130, laneS: 26, from: null, to: null }] }, positions)
    expect(revealT(e, pit)).toBe(130)
  })
  it('counts only moments already reached', () => {
    const clock = createClock({ tStart: race.tStart, tEnd: race.tEnd, t: 50 })
    const live = createLive(engine, clock, [{ ...pit, t: 40 }, pit], 'AAA')
    expect(live.get().seen).toBe(1)
    live.dispose()
    clock.dispose()
  })
})

describe('sync', () => {
  it('holds the offset, survives a look elsewhere, and freezes when both are paused', () => {
    let wall = 0
    const clock = createClock({ tStart: -10, tEnd: 1000, wallNow: () => wall, raf: () => 1, caf: () => {} })
    const state = vi.fn()
    const sync = createSync(clock, state, () => wall)
    sync.start(0)
    wall = 10_000
    sync.nudge(0.5)
    expect(clock.now()).toBeCloseTo(10.5)
    clock.pause()
    wall = 20_000
    clock.play()
    expect(sync.videoT()).toBeCloseTo(10.5)
    sync.leave()
    clock.seek(500)
    wall = 25_000
    sync.back()
    expect(clock.now()).toBeCloseTo(15.5)
    expect(state.mock.calls.map((c) => c[0])).toEqual(['locked', 'away', 'locked'])
  })
})

it('smooths small changes and snaps on big ones', () => {
  const s = createSmoother()
  s(1)
  expect(s(1.1)).toBeCloseTo(1.035)
  expect(s(20)).toBe(20)
  expect(s(null)).toBeNull()
})
