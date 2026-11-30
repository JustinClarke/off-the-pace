import { describe, it, expect } from 'vitest'
import { cliffSentence, degradationTakeaway, summariseWear, type CompoundWear } from './fanTakeaway'
import { transform } from './transform'
import type { DegradationProfileRow } from './queries'

const w = (compound: string, stints: number, lossS = 2, typicalLap = 20): CompoundWear => ({
  compound, stints, typicalLap, lossS, onset: null,
})

const row = (lap_in_stint: number, lap_count: number, avg_pace_loss_s: number): DegradationProfileRow => ({
  compound: 'MEDIUM', lap_in_stint, avg_pace_loss_s, std_pace_loss_s: 0.1, cliff_onset_laps: 16,
  onset_source: 'fitted', onset_iqr_low: null, onset_iqr_high: null, lap_count,
})

describe('summariseWear', () => {
  it('reads the loss at the last lap half the stints reached', () => {
    const rows = [row(2, 20, 0.3), row(10, 18, 1.5), row(17, 12, 3.1), row(18, 8, 3.4), row(27, 1, 4)]
    expect(summariseWear(rows, transform(rows))).toEqual([
      { compound: 'MEDIUM', stints: 20, typicalLap: 17, lossS: 3.1, onset: { kind: 'measured', lap: 16 } },
    ])
  })

  it('survives no rows', () => {
    expect(summariseWear([], [])).toEqual([])
  })
})

describe('degradationTakeaway', () => {
  it('empty', () => {
    expect(degradationTakeaway([]).headline).toMatch(/no dry-tyre stints/)
    expect(degradationTakeaway([]).lead).toBeNull()
  })

  it('thin: nobody has enough stints', () => {
    const t = degradationTakeaway([w('SOFT', 3), w('HARD', 2)])
    expect(t.thin).toBe(true)
    expect(t.detail).toContain('Best guess from 3 Soft stints')
  })

  it('tie on use', () => {
    const t = degradationTakeaway([w('MEDIUM', 20, 3.1, 17), w('HARD', 20, 2.4, 35)])
    expect(t.headline).toBe(
      'Medium and Hard tyres were used equally: the model puts Medium about 3.10s a lap slower by lap 17 and Hard about 2.40s a lap slower by lap 35.',
    )
  })

  it('clear: most-used compound, skipping thin ones', () => {
    const t = degradationTakeaway([w('SOFT', 3, 9), w('MEDIUM', 23, 3.117, 17), w('HARD', 21)])
    expect(t.headline).toBe('The model puts Medium tyres about 3.12s a lap slower than new by lap 17 of a stint.')
    expect(t.lead).toBe('MEDIUM')
  })

  it('no measurable loss', () => {
    expect(degradationTakeaway([w('HARD', 9, 0.001)]).headline).toContain('Hard tyres no slower than new')
  })
})

describe('cliffSentence', () => {
  it('keeps the source notes', () => {
    expect(cliffSentence({ kind: 'measured', lap: 26 })).toContain('from about lap 26.')
    expect(cliffSentence({ kind: 'estimate', range: [14, 23] })).toContain('estimate, no data for this track')
    expect(cliffSentence({ kind: 'measured', lap: 26, borrowed: true })).toContain('from other seasons or tracks')
    expect(cliffSentence(null)).toBe('')
  })
})
