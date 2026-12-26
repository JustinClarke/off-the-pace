import { describe, expect, it } from 'vitest'
import { createEngine } from '../engine'
import { LENGTH, makeFixture } from './fixture'

const { race, positions } = makeFixture()
const e = createEngine(race, positions)
const codes = (t: number) => e.order(t).map((r) => r.code)
const row = (code: string, t: number) => e.order(t).find((r) => r.code === code)!
const R = LENGTH / (2 * Math.PI)

describe('sampling', () => {
  it('interpolates progress between samples and stays on the road', () => {
    const p = e.pos('AAA', 25.1)!
    expect(p.progress).toBeCloseTo(0.502, 4)
    expect(p.s).toBeCloseTo(502, 0)
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(R, 1)
  })
  it('never jumps: 60 fps steps stay close to true speed, pit entry included', () => {
    let last = { ...e.pos('BBB', 105)! }
    for (let t = 105 + 1 / 60; t < 120; t += 1 / 60) {
      const p = e.pos('BBB', t)!
      expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(0.75)
      last = { ...p }
    }
  })
  it('uses the measured position in the pit lane', () => {
    const p = e.pos('BBB', 112.5)!
    expect(p.inPit).toBe(true)
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(R - 15, 0)
  })
  it('writes into out and allocates nothing', () => {
    const out = {} as NonNullable<ReturnType<typeof e.pos>>
    expect(e.pos('AAA', 10, out)).toBe(out)
  })
  it('is null after a car stops, and for unknown cars', () => {
    expect(e.pos('DDD', 59)).not.toBeNull()
    expect(e.pos('DDD', 61)).toBeNull()
    expect(e.pos('ZZZ', 10)).toBeNull()
    expect(e.car('AAA', 10)).toBeNull()
  })
  it('tangents are unit length and point forwards', () => {
    const a = e.trackAt(0)
    expect(Math.hypot(a.tx, a.ty, a.tz)).toBeCloseTo(1)
    expect(a.ty).toBeGreaterThan(0.99)
    expect(e.trackAt(-10).y).toBeCloseTo(e.trackAt(LENGTH - 10).y, 6)
  })
})

describe('order', () => {
  it('is the grid before lights out, with no gaps', () => {
    expect(codes(-5)).toEqual(['BBB', 'AAA', 'CCC', 'DDD'])
    expect(row('AAA', -5).gapAhead).toBeNull()
  })
  it('follows progress once racing', () => expect(codes(40)).toEqual(['AAA', 'BBB', 'DDD', 'CCC']))
  it('sends a retired car to the bottom, from that moment only', () => {
    expect(row('DDD', 59).retired).toBe(false)
    expect(row('DDD', 61)).toMatchObject({ retired: true, pos: 4, gapLeader: null })
  })
  it('freezes as cars take the flag', () => {
    expect(e.flagT).toBe(250)
    expect(codes(310)).toEqual(['AAA', 'BBB', 'CCC', 'DDD'])
    expect(row('BBB', 260).gapLeader).toBeCloseTo(7)
    expect(row('BBB', 310).gapLeader).toBeCloseTo(7)
    expect(row('CCC', 310).lapsDown).toBe(1)
  })
})

describe('gaps', () => {
  it('is the time since the car ahead passed the same point', () => {
    // At p laps, BBB is 2 + p seconds behind AAA.
    const p = (100 - 2) / 51
    expect(row('BBB', 100).gapLeader).toBeCloseTo(2 + p, 1)
    expect(row('BBB', 100).gapAhead).toBeCloseTo(2 + p, 1)
  })
  it('holds order and gap steady across the start line', () => {
    // AAA starts lap 2 at 50 s, BBB at 53 s: between the two only the lap numbers differ.
    let last = row('BBB', 49).gapAhead!
    for (let t = 49; t < 55; t += 0.05) {
      expect(codes(t).slice(0, 2)).toEqual(['AAA', 'BBB'])
      const g = row('BBB', t).gapAhead!
      expect(Math.abs(g - last)).toBeLessThan(0.1)
      last = g
    }
  })
  it('shows no gap that would contain a red flag stoppage', () => {
    const red = createEngine({ ...race, status: [{ t0: 100, t1: 120, status: 'red' }] }, positions)
    const gap = (t: number) => red.order(t).find((r) => r.code === 'BBB')!.gapLeader
    expect(gap(99)).not.toBeNull()
    expect(gap(110)).toBeNull()
    expect(gap(121)).toBeNull()
    expect(gap(130)).toBeCloseTo(4.5, 0)
  })
  it('switches to the official classification only once every car is home', () => {
    const finish: Record<string, number> = { AAA: 2, BBB: 1, CCC: 3, DDD: 4 }
    const off = createEngine({ ...race, drivers: race.drivers.map((d) => ({ ...d, finish: finish[d.code] })) }, positions)
    expect(off.order(270)[0].code).toBe('AAA')
    expect(off.order(290)[0].code).toBe('BBB')
  })
  it('counts laps down', () => {
    expect(row('CCC', 100).lapsDown).toBe(0)
    expect(row('CCC', 200).lapsDown).toBe(1)
  })
  it('timeAt finds the moment a car moved off, not when it first stopped there', () => {
    expect(e.timeAt('CCC', -0.0299)!).toBeGreaterThan(0)
    expect(e.timeAt('AAA', 1)).toBeCloseTo(50, 1)
    expect(e.timeAt('AAA', 99)).toBeNull()
  })
})

describe('laps and status', () => {
  it('turns the lap over at the line', () => {
    expect(e.lapAt('AAA', -5)).toBe(1)
    expect(e.lapAt('AAA', 49.9)).toBe(1)
    expect(e.lapAt('AAA', 50.1)).toBe(2)
    expect(e.raceLapAt(49.9)).toBe(1)
    expect(e.raceLapAt(50)).toBe(2)
  })
  it('never counts past the distance', () => {
    expect(e.lapAt('AAA', 300)).toBe(5)
    expect(e.lapAt('CCC', 310)).toBe(4)
    expect(e.raceLapAt(310)).toBe(5)
  })
  it('reads tyres from the lap under way', () => {
    expect(row('AAA', 60)).toMatchObject({ compound: 'MEDIUM', tyreAge: 2 })
    expect(row('AAA', 110)).toMatchObject({ compound: 'HARD', tyreAge: 1 })
  })
  it('shows the most serious status', () => {
    expect([90, 105, 115, 135, 145].map((t) => e.statusAt(t))).toEqual(['green', 'yellow', 'sc', 'yellow', 'green'])
  })
})
