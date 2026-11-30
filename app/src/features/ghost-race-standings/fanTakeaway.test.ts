import { describe, it, expect } from 'vitest'
import { MIN_RACES_TO_RANK, ghostStandingRows, ghostTakeaway, listNames } from './fanTakeaway'
import { CONFIDENCE_FLOOR } from './transform'
import type { LeaderboardEntry } from './transform'

const row = (rank: number, driverId: string, affinityS: number, over: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({
  rank, driverId, affinityS, rawAffinityS: affinityS, ciLowS: affinityS - 0.2, ciHighS: affinityS + 0.2, seS: 0.1,
  confidence: 0.44, races: 4, seasons: 4, gapToLeaderS: 0, constructorId: 'ferrari', ...over,
})
const name = (c: string) => `Name ${c}`
const where = { circuit: 'Monaco', era: '2022–2024' }
const thin = { confidence: 0.17, races: 1 }
/** The published Monaco 2022–2024 shape: two 2-race drivers estimate better than the second eligible driver. */
const monaco = () => [
  row(1, 'VER', 1.583, { ciHighS: 2.115 }), row(2, 'PER', 1.837, { confidence: 0.286, races: 2 }),
  row(3, 'HUL', 1.846, { confidence: 0.286, races: 2 }), row(4, 'NOR', 2.029), row(5, 'ALO', 2.096), row(6, 'PIA', 2.136),
]

describe('ghostTakeaway', () => {
  it('empty', () => {
    expect(ghostTakeaway([], where, name).headline).toBe('There is no driver record for Monaco (2022–2024) yet.')
  })

  it('thin: nobody has enough races', () => {
    const t = ghostTakeaway([row(1, 'AAA', 1, thin), row(2, 'BBB', 2, thin)], where, name)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('Too few races at Monaco (2022–2024) to name a leader. Name AAA has the best figure so far.')
  })

  it('single eligible driver', () => {
    const t = ghostTakeaway([row(1, 'AAA', 1), row(2, 'BBB', 2, thin)], where, name)
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/Name AAA is the only driver with enough races/)
  })

  it('clear leader beyond the likely range, all figures positive', () => {
    const t = ghostTakeaway([row(1, 'AAA', 1.0), row(2, 'BBB', 1.45)], where, name)
    expect(t.close).toBe(false)
    expect(t.headline).toBe('In equal cars, the model puts Name AAA first at Monaco (2022–2024), about 0.45s a lap clear of Name BBB.')
    expect(t.headline).not.toMatch(/faster|slower/)
  })

  it('too close to call between two', () => {
    const t = ghostTakeaway([row(1, 'AAA', 1.0), row(2, 'BBB', 1.15), row(3, 'CCC', 1.9)], where, name)
    expect(t.close).toBe(true)
    expect(t.headline).toBe('Too close to call at Monaco (2022–2024) between Name AAA and Name BBB.')
    expect(t.detail).toContain("Name AAA has the best estimate and Name BBB's is 0.15s a lap behind it.")
    expect(t.detail).toContain('Both sit inside')
    expect(t.detail).not.toMatch(/ahead|clear of/)
    expect(t.within).toEqual(['AAA', 'BBB'])
  })

  it('too close to call names a long group briefly', () => {
    const rows = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF'].map((c, i) => row(i + 1, c, 1 + i * 0.02))
    expect(ghostTakeaway(rows, where, name).headline).toBe(
      'Too close to call at Monaco (2022–2024): Name AAA, Name BBB, Name CCC and 3 others.',
    )
  })

  it('level with no likely range is still too close', () => {
    const noRange = { ciHighS: null as unknown as number }
    const t = ghostTakeaway([row(1, 'AAA', 1.0, noRange), row(2, 'BBB', 1.001, noRange)], where, name)
    expect(t.close).toBe(true)
    expect(t.detail).toContain('same best estimate')
    expect(t.detail).not.toContain('likely range')
  })

  it('no likely range on a clear gap says rough guide', () => {
    const t = ghostTakeaway([row(1, 'AAA', 1.0, { ciHighS: null as unknown as number }), row(2, 'BBB', 1.5)], where, name)
    expect(t.detail).toContain('rough guide')
  })

  it('a thin driver with a better figure cannot lead but is mentioned', () => {
    const t = ghostTakeaway([row(1, 'THN', 0.5, thin), row(2, 'AAA', 1.0), row(3, 'BBB', 1.6)], where, name)
    expect(t.headline).toContain('puts Name AAA first')
    expect(t.detail).toContain('Name THN has a better figure but too few races to be ranked.')
  })

  it('names the same drivers the cards and the ranked bars lead with', () => {
    const t = ghostTakeaway(monaco(), where, name)
    const { ranked, unranked } = ghostStandingRows(monaco())
    expect(t.headline).toBe('Too close to call at Monaco (2022–2024): Name VER, Name NOR and Name ALO.')
    expect(t.within).toEqual(['VER', 'NOR', 'ALO'])
    expect(ranked.slice(0, 3).map((r) => r.entry.driverId)).toEqual(t.within)
    expect(unranked.map((r) => r.entry.driverId)).toEqual(['PER', 'HUL'])
    // The gap the headline quotes is the gap the second card and bar show.
    expect(ranked[1].gapS).toBeCloseTo(0.446, 3)
    expect(t.detail).toContain('0.45s a lap behind it')
  })

  it('gaps are measured from the best ranked driver, so a thin driver can come out better', () => {
    const { ranked, unranked } = ghostStandingRows([row(1, 'THN', 0.5, thin), row(2, 'AAA', 1.0), row(3, 'BBB', 1.6)])
    expect(ranked.map((r) => [r.entry.driverId, Number(r.gapS.toFixed(2))])).toEqual([['AAA', 0], ['BBB', 0.6]])
    expect(unranked.map((r) => Number(r.gapS.toFixed(2)))).toEqual([-0.5])
  })

  it('drivers with no estimate are counted, not drawn', () => {
    const r = ghostStandingRows([row(1, 'AAA', Number.NaN, thin), row(2, 'BBB', 1.0)])
    expect(r.noEstimate).toBe(1)
    expect(r.ranked).toHaveLength(1)
    expect(r.unranked).toHaveLength(0)
  })

  it('with nobody ranked, gaps fall back to the best figure shown', () => {
    const r = ghostStandingRows([row(1, 'AAA', 1, thin), row(2, 'BBB', 2, thin)])
    expect(r.ranked).toHaveLength(0)
    expect(r.unranked.map((x) => x.gapS)).toEqual([0, 1])
  })

  it('the minimum race count matches the confidence floor', () => {
    const confidence = (n: number) => n / (n + 5)
    expect(confidence(MIN_RACES_TO_RANK)).toBeGreaterThanOrEqual(CONFIDENCE_FLOOR)
    expect(confidence(MIN_RACES_TO_RANK - 1)).toBeLessThan(CONFIDENCE_FLOOR)
  })

  it('listNames keeps four, then counts the rest', () => {
    expect(listNames(['A', 'B', 'C', 'D'])).toBe('A, B, C and D')
    expect(listNames(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 others')
  })
})
