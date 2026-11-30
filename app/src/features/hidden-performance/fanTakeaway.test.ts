import { describe, it, expect } from 'vitest'
import { hiddenRaceTakeaway, hiddenSeasonTakeaway, onePlace, shortDrives, usualSentence, wholePlaces } from './fanTakeaway'
import type { HiddenPerformanceEntry, SeasonEntry } from './transform'

const drive = (driver: string, adj: number | null, over: Partial<HiddenPerformanceEntry> = {}): HiddenPerformanceEntry => ({
  driver, team: 'McLaren', race: `Track ${driver}`, predicted: 4, actual: 15, delta: -11, adjustedDelta: adj,
  adjustedDeltaZ: null, finishPosSe: 1.5, confidence: 0.6, laps: 50, affinityS: null, affinityConf: null, driverRating: null, ...over,
})
const season = (driver: string, adj: number, over: Partial<SeasonEntry> = {}): SeasonEntry => ({
  driver, team: 'Alpine', meanRawDelta: -2, meanAdjustedDelta: adj, sdAdjustedDelta: 0.5, nRaces: 20, totalLaps: 900,
  meanConfidence: 0.6, driverRating: null, ...over,
})
const name = (c: string) => `Name ${c}`
const ctx = { car: '2025 Ferrari' }

describe('shortDrives', () => {
  it('needs both a lower finish than the model and a team-adjusted shortfall', () => {
    const rows = [drive('AAA', -5), drive('RAW', -5, { delta: 2 }), drive('ADJ', 3), drive('NUL', null), drive('BBB', -9)]
    expect(shortDrives(rows).map((r) => r.driver)).toEqual(['BBB', 'AAA'])
  })
})

describe('hiddenRaceTakeaway', () => {
  it('empty', () => {
    expect(hiddenRaceTakeaway([], ctx, name).headline).toBe('There are no drives to compare with the 2025 Ferrari yet.')
  })
  it('all drives beat the model', () => {
    const t = hiddenRaceTakeaway([drive('AAA', 4, { delta: 3 })], ctx, name)
    expect(t.headline).toMatch(/No drive finished clearly lower/)
  })
  it('clear leader', () => {
    const t = hiddenRaceTakeaway([drive('AAA', -18), drive('BBB', -12)], ctx, name)
    expect(t.headline).toBe("Compared with their team's usual, Name AAA's drive at Track AAA fell furthest short of the model.")
    expect(t.detail).toContain('the model had Name AAA P4; the real finish was P15, 11 places lower.')
    // 11 places lower than the model, on top of a team that usually beats it by 7, is 18: every figure is explained.
    expect(t.detail).toContain('McLaren drivers usually finish about 7 places better than the model has them in this car, so this drive is about 18 places short of that.')
    expect(t.detail).not.toMatch(/points/)
  })
  it('too close inside the give-or-take', () => {
    const t = hiddenRaceTakeaway([drive('AAA', -13), drive('BBB', -12), drive('CCC', -11.9)], ctx, name)
    expect(t.close).toBe(true)
    expect(t.headline).toBe(
      'Too close to call: Name AAA at Track AAA and Name BBB at Track BBB, plus 1 other drive, fell furthest short of the model.',
    )
  })
  it('exact tie with no give-or-take', () => {
    const t = hiddenRaceTakeaway([drive('AAA', -10, { finishPosSe: null }), drive('BBB', -10)], ctx, name)
    expect(t.close).toBe(true)
  })
  it('single', () => {
    expect(hiddenRaceTakeaway([drive('AAA', -10)], ctx, name).headline).toMatch(/is the only one/)
  })
  it('no give-or-take says rough guide', () => {
    const t = hiddenRaceTakeaway([drive('AAA', -18, { finishPosSe: null }), drive('BBB', -2)], ctx, name)
    expect(t.detail).toContain('rough guide')
  })
})

describe('hiddenSeasonTakeaway', () => {
  const s = { season: 2025 }
  it('empty', () => {
    expect(hiddenSeasonTakeaway([], s, name).headline).toBe('There are no season figures to compare for 2025 yet.')
  })
  it('nobody short', () => {
    expect(hiddenSeasonTakeaway([season('AAA', 1)], s, name).headline).toMatch(/Nobody fell further short/)
  })
  it('thin', () => {
    const t = hiddenSeasonTakeaway([season('AAA', -4, { nRaces: 1, sdAdjustedDelta: null })], s, name)
    expect(t.thin).toBe(true)
    expect(t.detail).toContain('only 1 race,')
  })
  it('single', () => {
    expect(hiddenSeasonTakeaway([season('AAA', -4)], s, name).headline).toMatch(/only Name AAA/)
  })
  it('tie', () => {
    const t = hiddenSeasonTakeaway([season('AAA', -2), season('BBB', -1.99)], s, name)
    expect(t.close).toBe(true)
  })
  it('margin inside the race-to-race swing is too close', () => {
    const t = hiddenSeasonTakeaway([season('AAA', -3.15, { sdAdjustedDelta: 3.9 }), season('BBB', -1.94)], s, name)
    expect(t.headline).toBe('Too close to call for 2025: Name AAA and Name BBB head the list of drivers who fell short.')
    expect(t.detail).toContain('about 3.9 places')
  })
  it('clear leader, skipping a thin row', () => {
    const t = hiddenSeasonTakeaway([season('THN', -9, { nRaces: 2 }), season('AAA', -3), season('BBB', -1)], s, name)
    expect(t.headline).toBe("Over 2025, Name AAA fell furthest short of the model compared with their team's usual.")
    expect(t.detail).toContain('about 3.0 places a race')
  })
})

describe('place words', () => {
  it('rounds', () => {
    expect(wholePlaces(-17.6)).toBe('18 places')
    expect(wholePlaces(-1)).toBe('1 place')
    expect(wholePlaces(-0.2)).toBe('under a place')
    expect(onePlace(-1)).toBe('1.0 place')
    expect(onePlace(-3.15)).toMatch(/^3\.[12] places$/)
  })
})

describe('usualSentence', () => {
  const d = (delta: number, adjustedDelta: number) => ({ ...drive('AAA', adjustedDelta, { delta }), adjustedDelta })
  it('says which way the team usually sits against the model', () => {
    expect(usualSentence(d(-7, -18))).toContain('about 11 places better than the model has them')
    expect(usualSentence(d(-16, -11.5))).toContain('about 5 places worse than the model has them')
    expect(usualSentence(d(-6, -6.2))).toContain('about where the model has them')
  })
})
