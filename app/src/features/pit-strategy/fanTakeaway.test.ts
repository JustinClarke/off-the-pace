import { describe, it, expect } from 'vitest'
import { buildStrategies, pitTakeaway, stopWords, tyreSequence, type DriverStrategy } from './fanTakeaway'
import type { GanttStint } from '../../ui/charts/Gantt'
import type { FanFinishRow } from './fanQueries'

const stint = (driverId: string, stintNumber: number, compound: string): GanttStint => ({
  driverId, stintNumber, compound, startLap: stintNumber * 10 - 9, endLap: stintNumber * 10,
  verdict: null, overrunLaps: null, opportunityCostS: null, optimalPitLapInStint: null, cliffLapInStint: null,
  pitDurationS: null, tyreManagementScore: null, optimalPitLapConfidence: null,
})

const driver = (code: string, finish: number | null, compounds: string[]): DriverStrategy => ({
  code, finish, stints: compounds.map((c, i) => stint(code, i + 1, c)), stops: compounds.length - 1,
})

const one = ['MEDIUM', 'HARD']
const two = ['SOFT', 'HARD', 'MEDIUM']
const name = (c: string) => `Name ${c}`
const opts = { haveResults: true, redFlag: false }

describe('buildStrategies', () => {
  it('orders classified finishers first and counts changes', () => {
    const results: FanFinishRow[] = [
      { driver_id: 'BBB', finish_position: 1, is_classified: true },
      { driver_id: 'AAA', finish_position: 2, is_classified: true },
      { driver_id: 'CCC', finish_position: 19, is_classified: false },
    ]
    const s = buildStrategies(
      [stint('CCC', 1, 'SOFT'), stint('AAA', 2, 'HARD'), stint('AAA', 1, 'MEDIUM'), stint('BBB', 1, 'HARD')],
      results,
    )
    expect(s.map((d) => [d.code, d.finish, d.stops])).toEqual([['BBB', 1, 0], ['AAA', 2, 1], ['CCC', null, 0]])
    expect(s[1].stints.map((x) => x.compound)).toEqual(['MEDIUM', 'HARD'])
  })
})

describe('words', () => {
  it('stops and changes', () => {
    expect(stopWords(0, false)).toBe('no stops')
    expect(stopWords(1, false)).toBe('1 stop')
    expect(stopWords(2, true)).toBe('2 tyre changes')
  })
  it('tyre sequence', () => {
    expect(tyreSequence(driver('A', 1, two).stints)).toBe('Soft, Hard, then Medium')
    expect(tyreSequence(driver('A', 1, ['', '']).stints)).toBeNull()
  })
})

describe('pitTakeaway', () => {
  it('empty', () => {
    expect(pitTakeaway([], opts, name).headline).toMatch(/no tyre record/)
  })

  it('thin: too few finishers', () => {
    const t = pitTakeaway([driver('AAA', 1, one), driver('BBB', 2, one)], opts, name)
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/Only 2 finishers/)
    expect(t.detail).toContain('Name AAA won on Medium, then Hard.')
  })

  it('clear majority with the winner, ignoring cars that did not finish', () => {
    const field = [
      driver('AAA', 1, one), driver('BBB', 2, one), driver('CCC', 3, one), driver('DDD', 4, one), driver('EEE', 5, two),
      driver('FFF', null, ['SOFT']),
    ]
    const t = pitTakeaway(field, opts, name)
    expect(t.headline).toBe('Most finishers made 1 stop. Name AAA won on Medium, then Hard.')
    expect(t.detail).toBe('4 of 5 finishers did.')
    expect(t.counted).toBe(5)
  })

  it('most common without a majority', () => {
    const field = [
      driver('AAA', 1, two), driver('BBB', 2, two), driver('CCC', 3, two), driver('DDD', 4, one), driver('EEE', 5, one),
      driver('FFF', 6, ['HARD']),
    ]
    expect(pitTakeaway(field, opts, name).headline).toMatch(/^The most common plan was 2 stops\./)
  })

  it('tie', () => {
    const field = [
      driver('AAA', 1, one), driver('BBB', 2, one), driver('CCC', 3, one), driver('DDD', 4, two), driver('EEE', 5, two),
      driver('FFF', 6, two),
    ]
    const t = pitTakeaway(field, opts, name)
    expect(t.headline).toMatch(/^No single plan: 1 stop and 2 stops were equally common\./)
    expect(t.detail).toBe('3 finishers each, out of 6.')
  })

  it('no results: counts everyone and names no winner', () => {
    const field = ['A', 'B', 'C', 'D', 'E'].map((c) => driver(c, null, one))
    const t = pitTakeaway(field, { haveResults: false, redFlag: false }, name)
    expect(t.headline).toBe('Most drivers made 1 stop.')
    expect(t.detail).toContain('names no winner')
  })

  it('red flag wording, missing winner and unrecorded tyres', () => {
    const field = [1, 2, 3, 4, 5].map((p) => driver(`D${p}`, p, ['', '']))
    const t = pitTakeaway(field, { haveResults: true, redFlag: true }, name)
    expect(t.headline).toBe('Most finishers made 1 tyre change. Name D1 won with 1 tyre change; the tyre types were not recorded.')
    expect(t.detail).toContain('red flag')
    expect(pitTakeaway(field.slice(1).concat(driver('D6', 6, one)), opts, name).detail).toContain('does not include the winner')
  })
})
