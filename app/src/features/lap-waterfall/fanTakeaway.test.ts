import { describe, it, expect } from 'vitest'
import { chartBars, plainBars, waterfallTakeaway } from './fanTakeaway'
import type { WaterfallResult } from './transform'

const result = (
  values: Partial<Record<'Fuel' | 'Compound' | 'Constructor' | 'Dirty Air' | 'Driver Skill' | 'Track noise', number | null>>,
  over: Partial<WaterfallResult> = {},
): WaterfallResult => ({
  driverId: 'AAA',
  raceId: '2025_1',
  bars: Object.entries(values).map(([label, value]) => ({ label, value: value ?? null, start: 0, sign: 'positive' as const })),
  closureGap: 0,
  nLaps: 50,
  nClosedLaps: 50,
  paceDeltaS: 1,
  ...over,
})
const run = (r: WaterfallResult | undefined) => waterfallTakeaway(r, 'Ann', 'Monza, 2025')

describe('waterfallTakeaway', () => {
  it('empty: no result, or nothing measured', () => {
    expect(run(undefined).headline).toMatch(/no measured laps/i)
    expect(run(result({ Fuel: null, Compound: null })).headline).toMatch(/no measured laps/i)
  })
  it('clear leader in plain words, ignoring track noise', () => {
    const t = run(result({ Fuel: 1.2, Compound: 0.8, 'Driver Skill': -0.4, 'Track noise': 9 }))
    expect(t.headline).toBe("Fuel load cost Ann the most on an average lap: about 1.20s, in the model's split.")
    expect(t.detail).toContain('50 counted laps')
    expect(t.detail).toContain('Every car pays')
    expect(t.thin).toBe(false)
  })
  it('car or driver leading has no shared-cost note', () => {
    const t = run(result({ Fuel: 0.2, Constructor: 0.9 }))
    expect(t.headline).toMatch(/^The car cost Ann the most/)
    expect(t.detail).not.toContain('Every car pays')
  })
  it('single measured part', () => {
    expect(run(result({ Fuel: 0.5, Compound: null })).headline).toMatch(/^Fuel load cost Ann the most/)
    expect(run(result({ Fuel: 0.5, Compound: null })).detail).toContain('no figure for the tyres')
  })
  it('tie', () => {
    const t = run(result({ Fuel: 1.201, Compound: 1.2, Constructor: 0.1 }))
    expect(t.headline).toBe("Fuel load and the tyres cost Ann about the same on an average lap: about 1.20s each, in the model's split.")
  })
  it('all negative or zero: names the biggest saving', () => {
    const t = run(result({ Constructor: -0.2, 'Driver Skill': -0.7, Fuel: 0 }))
    expect(t.headline).toBe("No part cost Ann time on an average lap. The biggest saving came from the driver part: about 0.70s, in the model's split.")
    expect(run(result({ Fuel: 0, Constructor: 0 })).headline).toMatch(/rounds to zero/)
  })
  it('thin: no lap with all parts measured', () => {
    const t = run(result({ Fuel: 1 }, { nClosedLaps: 0, nLaps: 1 }))
    expect(t.thin).toBe(true)
    expect(t.detail).toContain('1 counted lap.')
    expect(t.detail).toContain('may not add up')
  })
  it('renames bars to plain words', () => {
    expect(plainBars(result({ Compound: 1, 'Driver Skill': 1, Constructor: 1 }).bars).map((b) => b.label)).toEqual(['Tyres', 'Driver', 'Car'])
  })
})

describe('chartBars', () => {
  it('folds the per-bar coverage notes into one sentence and keeps unavailable bars as they are', () => {
    const bar = (label: string, note?: string, unavailable?: boolean) => ({ label, value: unavailable ? null : 1, start: 0, sign: 'positive' as const, note, unavailable })
    const out = chartBars([bar('Fuel', 'based on 49 of 50 laps'), bar('Compound', 'based on 49 of 50 laps'), bar('Constructor', 'no measured laps', true)])
    expect(out.coverage).toEqual(['Not measured on every lap. Fuel and Tyres: based on 49 of 50 laps.'])
    expect(out.bars.map((b) => b.note)).toEqual([undefined, undefined, 'no measured laps'])
  })
})
