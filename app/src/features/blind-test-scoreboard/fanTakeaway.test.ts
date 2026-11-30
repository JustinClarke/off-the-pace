import { describe, it, expect } from 'vitest'
import { MIN_LAPS, blindTakeaway, circuitLabel, cliffCalls, compoundLabel, rangeSentence } from './fanTakeaway'
import { CLIFF_CLASSES } from './transform'
import type { CliffClass, ConfusionCell } from './transform'

/** Build a full 4x4 matrix from [predicted, actual, count] triples. */
function matrix(entries: [CliffClass, CliffClass, number][]): ConfusionCell[] {
  return CLIFF_CLASSES.flatMap((predicted) =>
    CLIFF_CLASSES.map((actual) => ({
      predicted,
      actual,
      count: entries.filter((e) => e[0] === predicted && e[1] === actual).reduce((s, e) => s + e[2], 0),
      rowShare: 0,
    })),
  )
}
const ctx = { season: 2026, inSample: false }
const better = cliffCalls(matrix([
  ['none_in_stint', 'none_in_stint', 500],
  ['0_to_2', '0_to_2', 150],
  ['none_in_stint', '0_to_2', 50],
  ['0_to_2', 'none_in_stint', 100],
  ['none_in_stint', '3_to_5', 200],
]))

describe('cliffCalls', () => {
  it('counts right calls over all laps and per real window', () => {
    expect(better.total).toBe(1000)
    expect(better.share).toBeCloseTo(0.65)
    expect(better.guess).toEqual({ cls: 'none_in_stint', share: 0.6 })
    expect(better.windows[0]).toMatchObject({ total: 200, right: 150, share: 0.75 })
    expect(better.windows[2].share).toBeNull()
  })
  it('empty matrix', () => {
    expect(cliffCalls(matrix([])).share).toBeNull()
  })
})

describe('blindTakeaway', () => {
  it('empty', () => {
    expect(blindTakeaway(cliffCalls(matrix([])), ctx).headline).toMatch(/no laps to score/)
  })
  it('thin', () => {
    const t = blindTakeaway(cliffCalls(matrix([['0_to_2', '0_to_2', MIN_LAPS - 1]])), ctx)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('Only 99 laps here: too few to judge the model.')
    expect(t.detail).toContain('99 of them')
  })
  it('blind season, better than the repeat answer', () => {
    const t = blindTakeaway(better, ctx)
    expect(t.headline).toBe('On races it never saw, the model picked the right cliff window on 65% of laps.')
    expect(t.detail).toContain('Answering “no cliff” every time would score 60%, so the model is 5 points better.')
    expect(t.detail).toContain('never saw 2026')
  })
  it('in-sample season never claims a blind test', () => {
    const t = blindTakeaway(better, { season: 2025, inSample: true })
    expect(t.headline).not.toMatch(/never saw/)
    expect(t.headline).toContain('2025 laps it had already learned from')
    expect(t.detail).toContain('not a blind test')
  })
  it('tie with the repeat answer', () => {
    const calls = cliffCalls(matrix([['none_in_stint', 'none_in_stint', 700], ['none_in_stint', '0_to_2', 300]]))
    expect(blindTakeaway(calls, ctx).detail).toContain('too close to call')
  })
  it('worse than the repeat answer', () => {
    const calls = cliffCalls(matrix([['0_to_2', 'none_in_stint', 700], ['0_to_2', '0_to_2', 300]]))
    expect(blindTakeaway(calls, ctx).detail).toContain('which beats the model here')
  })
  it('names the filter', () => {
    expect(blindTakeaway(better, { ...ctx, scope: 'Soft tyres' }).detail).toMatch(/^Soft tyres only\. /)
  })
})

describe('rangeSentence', () => {
  const stat = (empirical: number, n = 1000) => ({ empirical, nominal: 0.8, n })
  it('nothing measured', () => expect(rangeSentence(stat(0, 0))).toBeNull())
  it('on target', () => expect(rangeSentence(stat(0.83))).toContain('close to the 80%'))
  it('above', () => expect(rangeSentence(stat(0.905))).toContain('wide side'))
  it('below', () => expect(rangeSentence(stat(0.6))).toContain('too narrow'))
})

describe('labels', () => {
  it('formats', () => {
    expect(circuitLabel('italian_grand_prix')).toBe('Italian Grand Prix')
    expect(compoundLabel('INTERMEDIATE')).toBe('Intermediate')
  })
})
