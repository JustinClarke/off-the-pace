import { describe, it, expect } from 'vitest'
import { fanSelection, gapWords, peakTakeaway, seriesPeaks, type Peak } from './fanTakeaway'
import { transform } from './transform'
import type { EraRatingRow } from './queries'

const peak = (driver_id: string, rating_s: number, season = 2020, half = 0.05, confidence = 0.8): Peak => ({
  driver_id, season, rating_s, lo: rating_s - half, hi: rating_s + half, confidence, races: 20,
})
const row = (driver_id: string, season: number, rating: number, confidence = 0.8): EraRatingRow => ({
  driver_id, season, era_adjusted_rating: rating, era_adjusted_rating_ci_low_s: rating - 0.1,
  era_adjusted_rating_ci_high_s: rating + 0.1, rating_confidence: confidence, n_races: confidence >= 0.5 ? 20 : 1,
  bridge_driver_anchor_flag: false,
})
const name = (c: string) => `Name ${c}`

describe('seriesPeaks', () => {
  it('takes the most negative solid season, ignoring a bigger one from too few races', () => {
    const rows = [row('AAA', 2019, -0.2), row('AAA', 2020, -0.5), row('AAA', 2021, -0.9, 0.17), row('BBB', 2020, -0.7)]
    const out = seriesPeaks(transform(rows).series, rows)
    expect(out.map((p) => [p.driver_id, p.season])).toEqual([['BBB', 2020], ['AAA', 2020]])
    expect(out[1]).toMatchObject({ rating_s: -0.5, races: 20 })
  })

  it('empty', () => {
    expect(seriesPeaks([], [])).toEqual([])
  })

  it('keeps a driver with only thin seasons', () => {
    const rows = [row('THN', 2020, -0.4, 0.17)]
    expect(seriesPeaks(transform(rows).series, rows)).toHaveLength(1)
  })
})

describe('fanSelection', () => {
  const peaks = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((c, i) => peak(`${c}${c}${c}`, -1 + i / 10))

  it('top five, plus favourite and extra without duplicates', () => {
    expect(fanSelection(peaks, null, '')).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE'])
    expect(fanSelection(peaks, 'GGG', 'FFF')).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'GGG', 'FFF'])
    expect(fanSelection(peaks, 'AAA', 'ZZZ')).toHaveLength(5)
  })
})

describe('gapWords', () => {
  it('words the sign', () => {
    expect(gapWords(-0.54)).toBe('0.54s ahead')
    expect(gapWords(0.1)).toBe('0.10s behind')
    expect(gapWords(0.001)).toBe('level')
  })
})

describe('peakTakeaway', () => {
  it('empty', () => {
    expect(peakTakeaway([], name).headline).toMatch(/no season ratings/i)
  })

  it('thin', () => {
    const t = peakTakeaway([peak('AAA', -0.4, 2020, 0.1, 0.2)], name)
    expect(t.thin).toBe(true)
    expect(t.headline).toContain('Name AAA (2020) looks highest so far')
  })

  it('single', () => {
    const t = peakTakeaway([peak('AAA', -0.4)], name)
    expect(t.headline).toContain('only driver')
    expect(t.thin).toBe(true)
  })

  it('tie', () => {
    const t = peakTakeaway([peak('AAA', -0.4, 2019), peak('BBB', -0.395, 2021), peak('CCC', -0.1)], name)
    expect(t.headline).toBe('Too close to call: Name AAA (2019) and Name BBB (2021) share the highest peak.')
  })

  it('too close when the likely ranges overlap', () => {
    const t = peakTakeaway([peak('AAA', -0.5, 2019, 0.2), peak('BBB', -0.4, 2021, 0.2)], name)
    expect(t.headline).toMatch(/^Too close to call/)
    expect(t.detail).toContain('ranges overlap')
  })

  it('clear peak', () => {
    const t = peakTakeaway([peak('AAA', -0.98, 2025), peak('BBB', -0.54, 2021)], name)
    expect(t.headline).toBe('Name AAA peaked highest: about 0.98s a lap ahead of their teammate in 2025.')
    expect(t.detail).toMatch(/^The next best peak is 0\.54s ahead, by Name BBB \(2021\)\./)
  })

  it('nobody ahead of their teammate', () => {
    expect(peakTakeaway([peak('AAA', 0.1), peak('BBB', 0.3)], name).headline).toMatch(/No driver has a season clearly ahead/)
  })
})
