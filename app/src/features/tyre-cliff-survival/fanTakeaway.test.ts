import { describe, it, expect } from 'vitest'
import { onsetSentence, summariseCompound, survivalTakeaway, type CompoundSurvival } from './fanTakeaway'

const c = (compound: string, cliffed: number, stints = 12): CompoundSurvival => ({
  compound, stints, cliffed, longestLap: 30, unknown: 0,
})

describe('summariseCompound', () => {
  it('counts the stints that ran past the cliff and the longest one', () => {
    const s = summariseCompound('MEDIUM', [{ stint_length: 10, cliffed: false }, { stint_length: 22, cliffed: true }])
    expect(s).toEqual({ compound: 'MEDIUM', stints: 2, cliffed: 1, longestLap: 22, unknown: 0 })
  })

  it('counts a stint with no cliff reading apart, never as "did not cliff"', () => {
    const s = summariseCompound('HARD', [{ stint_length: 10, cliffed: false }, { stint_length: 22, cliffed: true }, { stint_length: 40, cliffed: null }])
    expect(s).toEqual({ compound: 'HARD', stints: 2, cliffed: 1, longestLap: 22, unknown: 1 })
  })

  it('survives no stints', () => {
    expect(summariseCompound('SOFT', [])).toMatchObject({ stints: 0, cliffed: 0, longestLap: 0 })
  })
})

describe('survivalTakeaway', () => {
  it('empty', () => {
    expect(survivalTakeaway('SOFT', [], null).headline).toBe('There are no clean Soft stints to read for this race.')
    expect(survivalTakeaway('SOFT', [c('SOFT', 0, 0)], null).headline).toMatch(/no clean Soft/)
  })

  it('thin: too few stints', () => {
    const t = survivalTakeaway('SOFT', [c('SOFT', 2, 3)], null)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('Only 3 clean Soft stints here: too few to say much about the cliff.')
    expect(t.detail).toBe('2 of 3 ran past it.')
  })

  it('none reached it', () => {
    const t = survivalTakeaway('HARD', [c('HARD', 0, 10)], null)
    expect(t.headline).toBe('No Hard stint in this race ran far enough to reach the tyre cliff.')
    expect(t.detail).toContain('lap 30')
  })

  it('counts stints, and never turns a stint end into a cliff lap', () => {
    // 13 long Hard stints with the cliff expected at lap 18: the answer is the count and lap 18, not a stint end.
    const t = survivalTakeaway('HARD', [{ compound: 'HARD', stints: 13, cliffed: 13, longestLap: 77, unknown: 0 }], { kind: 'measured', lap: 18 })
    expect(t.headline).toBe('All 13 Hard stints ran long enough to reach the tyre cliff, the model estimates.')
    expect(t.detail).toContain('at about lap 18')
    expect(`${t.headline} ${t.detail}`).not.toMatch(/by lap|77/)
  })

  it('part of the field', () => {
    expect(survivalTakeaway('MEDIUM', [c('MEDIUM', 8)], null).headline)
      .toBe('8 of 12 Medium stints ran long enough to reach the tyre cliff, the model estimates.')
  })
})

describe('survivalTakeaway with unknown stints', () => {
  const some = (cliffed: number, stints: number, unknown: number) => ({ compound: 'HARD', stints, cliffed, longestLap: 30, unknown })

  it('says the share is of stints with a recorded tyre age, and how many are not counted', () => {
    const t = survivalTakeaway('HARD', [some(7, 10, 11)], null)
    expect(t.headline).toBe('7 of 10 Hard stints with a recorded tyre age ran long enough to reach the tyre cliff, the model estimates.')
    expect(t.detail).toContain('11 more Hard stints have no recorded tyre age and are not counted either way.')
  })

  it('does not say no stint reached it when some are unknown', () => {
    expect(survivalTakeaway('HARD', [some(0, 6, 1)], null).headline)
      .toBe('None of the 6 Hard stints with a recorded tyre age ran far enough to reach the tyre cliff.')
  })

  it('says it is not known when every stint is unknown', () => {
    expect(survivalTakeaway('HARD', [some(0, 0, 4)], null).headline)
      .toBe('It is not known whether any Hard stint here reached the tyre cliff.')
  })
})

describe('onsetSentence', () => {
  it('keeps the page source notes', () => {
    expect(onsetSentence({ kind: 'estimate', range: [14, 23] })).toContain('estimate, no data for this track')
    expect(onsetSentence({ kind: 'estimate', range: null })).toContain('cannot pin down')
    expect(onsetSentence({ kind: 'measured', lap: 20, borrowed: true })).toContain('from other seasons or tracks')
    expect(onsetSentence({ kind: 'measured', lap: 20, unknown: true })).toContain('source unknown')
    expect(onsetSentence(null)).toBe('')
  })
})
