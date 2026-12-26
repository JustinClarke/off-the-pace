import { describe, expect, it } from 'vitest'
import type { Engine } from '../../core/engine'
import { Field } from '../../onboard/motion'
import { buildTrack } from '../../onboard/track'
import { rivalGap } from '../../onboard/versus'
import { brakeLimitM, brakePoint, compareLaps, PEDAL_CLOSE_S, type Comparison } from '../compare'
import { traceLap } from '../lap'
import { PALE, roadColor } from '../road'
import { brakeBands, LANE_M, sceneOf } from '../scene'
import { createTwin } from '../twin'
import { change, CORNERS, LENGTH, makeDuel, PLAIN, SECTORS } from './track'

const LATE = 1e6
const COLORS: [string, string] = ['#00d2be', '#ff9b52']
const compare = (e: Engine, a: string, la: number, b: string, lb: number, until = LATE): Comparison =>
  compareLaps(traceLap(e, a, la, until)!, traceLap(e, b, lb, until)!, CORNERS, SECTORS)
const LATER = change(0, { brake: 440 })
const race: Engine = { ...makeDuel([{ code: 'AAA', offset: 0, laps: [PLAIN, PLAIN, LATER] }, { code: 'BBB', offset: 1.3, laps: [PLAIN, PLAIN, PLAIN] }]), loadCar: () => Promise.resolve() }

const stage = (c: Comparison, codes: [string, string]) => {
  const twin = createTwin(race, c, codes)
  const scene = sceneOf(c, twin, codes, COLORS, 2020)
  return { twin, scene, field: new Field(race, buildTrack(race.race.track), undefined, scene.timeOf, scene.cars) }
}

describe('two laps of one driver on the road', () => {
  const c = compare(race, 'AAA', 3, 'AAA', 1)
  const { twin, scene, field } = stage(c, ['L3', 'L1'])
  it('are two cars, each with its own lap', () => {
    expect(scene.cars.map((x) => [x.key, x.driver, x.label])).toEqual([['L3', 'AAA', 'L3'], ['L1', 'AAA', 'L1']])
    expect(field.cars.map((x) => x.code)).toEqual(['L3', 'L1'])
    field.update(10, 0, 0, 'L3')
    expect(field.cars.every((x) => x.active)).toBe(true)
    expect(Math.round((field.cars[0].dist - field.cars[1].dist) / LENGTH)).toBe(2)
  })
  it('stand where the comparison says, side by side', () => {
    for (const t of [4, 9.13, 17.5, 25]) {
      field.update(t, 0, 0, 'L3')
      expect(Math.abs(field.cars[0].dist - 2 * LENGTH - twin.at(0, t))).toBeLessThan(1.5)
      expect(Math.abs(field.cars[1].dist - twin.at(1, t))).toBeLessThan(1.5)
      expect(field.cars.map((x) => x.lat)).toEqual([-LANE_M, LANE_M])
    }
  })
  it('run on their own time', () => {
    const start = (lap: number) => race.lapRow('AAA', lap)!.tStart
    expect(scene.timeOf('L3', 0)).toBeCloseTo(start(3), 1)
    expect(scene.timeOf('L1', 0)).toBeCloseTo(start(1), 1)
    expect(scene.timeOf('L1', 8) - scene.timeOf('L1', 0)).toBeCloseTo(8, 0)
  })
})

describe('the gap on the rival', () => {
  it('is the one the numbers beside it give, from the same level', () => {
    const c = compare(race, 'AAA', 3, 'BBB', 3)
    const { twin, scene } = stage(c, ['AAA', 'BBB'])
    const end = twin.timeOf(0, LENGTH)
    expect(scene.gapAt(end)).toBeCloseTo(c.diffS, 6)
    twin.levelAt(600)
    expect(scene.levelM()).toBe(600)
    expect(scene.gapAt(twin.timeOf(0, 600))).toBeCloseTo(0, 6)
    twin.levelAt(null)
    expect(scene.levelM()).toBeNull()
  })
  it('is said of the rival', () => {
    expect(rivalGap(0.124)).toBe('0.12 s behind')
    expect(rivalGap(-0.124)).toBe('0.12 s ahead')
    expect(rivalGap(0.004)).toBe('level')
    expect(rivalGap(NaN)).toBe('')
  })
})

describe('the road', () => {
  const c = compare(race, 'AAA', 3, 'BBB', 3)
  const { scene } = stage(c, ['AAA', 'BBB'])
  const o = { r: 0, g: 0, b: 0, a: 0, rival: false }
  it('has the colours of the map', () => {
    const map = roadColor(c, COLORS)
    let won = 0
    for (let s = 0; s < LENGTH; s += 5) {
      scene.paint(s, o)
      expect(`#${[o.r, o.g, o.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`).toBe(map(s))
      if (map(s) !== PALE) won++
      expect(o.a > 0.5).toBe(map(s) !== PALE)
    }
    expect(won).toBeGreaterThan(0)
  })
  it('marks the rival’s gains without relying on colour', () => {
    const back = stage(compare(race, 'BBB', 3, 'AAA', 3), ['BBB', 'AAA']).scene
    let rungs = 0
    for (let s = 0; s < LENGTH; s += 5) {
      back.paint(s, o)
      if (o.rival) rungs++
      scene.paint(s, o)
      expect(o.rival).toBe(false)
    }
    expect(rungs).toBeGreaterThan(0)
  })
  it('shows nothing past the point both have reached', () => {
    const part = compare(race, 'AAA', 3, 'BBB', 3, race.lapRow('BBB', 3)!.tStart + 12)
    const s = stage(part, ['AAA', 'BBB']).scene
    s.paint(part.reachedM + 30, o)
    expect(o.rival).toBe(false)
    for (const b of s.bands) expect((b.fromM + b.toM) / 2).toBeLessThanOrEqual(part.reachedM)
  })
})

describe('braking bands', () => {
  const inFirst = (c: Comparison) => brakeBands(c).filter((b) => b.fromM < 520)
  it('are apart when one car clearly braked later', () => {
    const c = compare(race, 'AAA', 3, 'BBB', 3)
    const [mine, theirs] = [0, 1].map((k) => inFirst(c).find((b) => b.side === k)!)
    expect(inFirst(c).length).toBe(2)
    expect(theirs.toM).toBeLessThanOrEqual(mine.fromM + 1e-6)
    // Never finer than the data: a quarter of a second at the speed the car was doing, unless the other band is in the way.
    for (const b of [mine, theirs]) expect(b.toM - b.fromM).toBeGreaterThan(10)
  })
  it('are one band for both when the difference is inside the limit', () => {
    const c = compare(race, 'AAA', 2, 'BBB', 2)
    const all = brakeBands(c)
    expect(all.length).toBe(3)
    expect(all.every((b) => b.side === null)).toBe(true)
  })
  it('change over exactly at the limit used for "braked later"', () => {
    const c = compare(race, 'AAA', 2, 'BBB', 2)
    const z = c.zones[1]
    const p = brakePoint(c.b, z)!
    const limit = brakeLimitM(c.b, p)
    expect(limit).toBeCloseTo((PEDAL_CLOSE_S * c.b.speed[p / 5]) / 3.6, 6)
    const at = (m: number) => {
      const brake = c.a.brake.map((v, i) => (c.a.s[i] < p + m && c.a.s[i] < z.apexM! ? 0 : c.a.s[i] <= z.apexM! ? 1 : v))
      const d = { ...c, a: { ...c.a, brake } }
      return brakeBands({ ...d, zones: [z] }).map((b) => b.side)
    }
    const under = Math.floor((limit - 1e-6) / 5) * 5
    expect(at(under)).toEqual([null])
    expect(at(under + 5)).toEqual([0, 1])
  })
  it('say nothing about a corner with a stop in it', () => {
    const c = compare(race, 'AAA', 3, 'BBB', 3)
    expect(brakeBands({ ...c, zones: c.zones.map((z) => ({ ...z, pit: 0 as const })) })).toEqual([])
  })
})
