import { describe, expect, it } from 'vitest'
import { makeFixture } from '../../core/__tests__/fixture'
import { createEngine } from '../../core/engine'
import type { RaceData, ReplayClock } from '../../core/types'
import { fmtT, giveaways, lapName, lapShort, makePin, move, moveNote, pinTime, stepHere, watchTime, withText } from '../moments'
import { cleanNote, problemWith } from '../schema'

const { race, positions } = makeFixture()
race.moments = [{ id: 'start', t: 0, tEnd: 5, lap: 1, kind: 'start', title: 'Lights out', body: '', drivers: [], importance: 5, origin: 'data' }]
const engine = createEngine(race, positions)
const clock = (t: number, playing: boolean, speed = 1) => ({ now: () => t, playing: () => playing, speed: () => speed }) as ReplayClock

describe('pinning', () => {
  it('steps back by the reaction time, scaled to the speed, and not at all when paused', () => {
    expect(pinTime(race, clock(100, true), 4)).toBe(96)
    expect(pinTime(race, clock(100, true, 5), 4)).toBe(80)
    expect(pinTime(race, clock(100, false), 4)).toBe(100)
    expect(pinTime(race, clock(-19, true), 4)).toBe(race.tStart)
  })
  it('fills in driver, lap, place and running order, and may be saved as it is', () => {
    const n = makePin(engine, 'BBB', 60)
    expect(n).toMatchObject({ draft: true, t: 60, tEnd: 72, lap: 2, drivers: ['BBB'], kind: 'note', origin: 'curated' })
    expect(n.body).toMatch(/^P2, \d+\.\d s behind AAA/)
    expect(n.s).toBeGreaterThan(0)
    expect(problemWith({ raceId: race.raceId, notes: [cleanNote(n)], journeys: [] }, race.raceId)).toBeNull()
  })
  it('works before the start and after a retirement', () => {
    expect(makePin(engine, 'AAA', -5)).toMatchObject({ lap: null, title: 'AAA, on the grid' })
    // DDD stopped on lap 2; the race is on lap 3.
    expect(makePin(engine, 'DDD', 105)).toMatchObject({ body: 'Out of the race.', lap: 3 })
  })
  it('takes the title from the first line and goes back to a pin when emptied', () => {
    const n = makePin(engine, 'AAA', 60)
    const w = withText(engine, n, 'Test title\nLine two\nLine three')
    expect(w).toMatchObject({ title: 'Test title', body: 'Line two\nLine three' })
    expect(w.draft).toBeUndefined()
    expect(withText(engine, w, '  ')).toEqual(n)
  })
  it('loses nothing when the first line is too long', () => {
    const w = withText(engine, makePin(engine, 'AAA', 60), 'x'.repeat(200))
    expect(w.title.length + w.body.length).toBe(200)
  })
  it('moves lap and automatic words with the time, but never written words', () => {
    const n = makePin(engine, 'AAA', 60)
    expect(moveNote(engine, n, 160)).toMatchObject({ t: 160, tEnd: 172, lap: 4, title: 'AAA, lap 4' })
    expect(moveNote(engine, withText(engine, n, 'Test title'), 160)).toMatchObject({ lap: 4, title: 'Test title', body: '' })
  })
})

it('speaks of a grid only when the race began with the lights', () => {
  const pit = { moments: race.moments.map((m) => ({ ...m, title: 'The cars leave the pit lane' })) }
  expect([lapName(race, -5, null), lapShort(race, -5, null), lapName(race, 60, 2), lapShort(race, 60, 2)]).toEqual(['On the grid', 'Grid', 'Lap 2', 'L2'])
  for (const r of [pit, { moments: [] }]) expect([lapName(r, -5, null), lapShort(r, -5, null)]).toEqual(['Before the start', 'Start'])
})

it('writes tenths without rounding surprises', () => {
  expect(fmtT(59.96)).toBe('0:01:00.0')
  expect(fmtT(4000.5)).toBe('1:06:40.5')
  expect(fmtT(-12.5)).toBe('−0:00:12.5')
})

it('reorders and measures journeys', () => {
  expect(move([1, 2, 3], 2, 0)).toEqual([3, 1, 2])
  expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
  expect(watchTime({ steps: [stepHere(race, 10, 30, 'AAA', 'map', 2), stepHere(race, 50, 45, 'AAA', 'map', 1)] })).toBe(15)
})

it('hints at simple giveaways only', () => {
  const r = { ...race, drivers: race.drivers.map((d, i) => ({ ...d, name: `Test Name${d.code}`, finish: i + 1 })) } as RaceData
  expect(giveaways(r, 'NameAAA wins')).toHaveLength(1)
  expect(giveaways(r, 'How AAA won it')[0]).toContain('NameAAA')
  expect(giveaways(r, 'NameBBB finishes second')).toHaveLength(1)
  expect(giveaways(r, 'NameDDD retires')[0]).toContain('does not finish')
  expect(giveaways(r, 'Follow NameAAA through the window of the pit wall')).toEqual([])
  expect(giveaways(r, '')).toEqual([])
})
