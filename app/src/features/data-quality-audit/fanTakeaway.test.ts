import { describe, it, expect } from 'vitest'
import { pctLabel, qualityTakeaway, seasonTotals } from './fanTakeaway'
import type { QualityResult } from './transform'

const race = (circuit_name: string, usable_laps: number, total_laps = 1000): QualityResult => ({
  race_id: `2025_${circuit_name}`, round: 1, circuit_name, usable_laps, total_laps,
  pct_usable: total_laps ? (100 * usable_laps) / total_laps : 0,
  neutralised_laps: 0, rain_laps: 10, out_in_laps: 40, major_outlier_laps: 0, anomaly_laps: 0,
})

describe('qualityTakeaway', () => {
  it('empty', () => {
    expect(qualityTakeaway([], 2025).headline).toBe('There are no laps to check for 2025.')
    expect(qualityTakeaway([race('A', 0, 0)], 2025, 1).detail).toContain('1 race has no lap data')
  })
  it('thin: a single race', () => {
    const t = qualityTakeaway([race('Monza', 800)], 2025)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('80% of laps are usable in 2025.')
    expect(t.detail).toContain('Only one race (Monza)')
  })
  it('clear: weighted by laps, names the toughest race', () => {
    const t = qualityTakeaway([race('A', 900), race('B', 100, 500), race('C', 800)], 2025)
    expect(t.headline).toBe('72% of laps are usable in 2025.')
    expect(t.detail).toContain('1,800 of 2,500 recorded laps')
    expect(t.detail).toContain('The toughest race is B, with 20% usable.')
    expect(t.thin).toBe(false)
  })
  it('tie for lowest, many tied, and all the same', () => {
    expect(qualityTakeaway([race('A', 500), race('B', 501), race('C', 900)], 2025).detail)
      .toContain('A and B have the fewest usable laps, at 50% each.')
    expect(qualityTakeaway([race('A', 500), race('B', 500), race('C', 500), race('D', 500), race('E', 900)], 2025).detail)
      .toContain('4 races share the lowest figure, at 50%.')
    expect(qualityTakeaway([race('A', 800), race('B', 800)], 2025).detail).toContain('Every race is about the same, at 80%.')
  })
  it('mentions races with no data', () => {
    expect(qualityTakeaway([race('A', 800), race('B', 700)], 2025, 2).detail).toContain('2 races have no lap data and are not in this figure.')
  })
})

describe('helpers', () => {
  it('never rounds to none or all', () => {
    expect(pctLabel(999, 1000)).toBe('over 99%')
    expect(pctLabel(1000, 1000)).toBe('100%')
    expect(pctLabel(1, 1000)).toBe('under 1%')
    expect(pctLabel(0, 10)).toBe('0%')
  })
  it('totals skip races with no laps', () => {
    expect(seasonTotals([race('A', 800), race('B', 0, 0)])).toEqual({ races: 1, total: 1000, usable: 800, rain: 10, outIn: 40 })
  })
})
