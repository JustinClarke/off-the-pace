import { describe, it, expect } from 'vitest'
import { eraTakeaway, likelyRange } from './fanTakeaway'
import type { EraRankRow } from './transform'

const row = (driver_id: string, rating: number, half = 0.05, n_races = 20): EraRankRow => ({
  rank: 1, driver_id, season: 2024, era_adjusted_rating: rating, ci_low: rating - half, ci_high: rating + half, ci_width: half * 2,
  rating_confidence: 0.8, n_races, bridge_driver_anchor_flag: false,
})
const name = (c: string) => `Name ${c}`

describe('eraTakeaway', () => {
  it('empty', () => {
    expect(eraTakeaway([], 2024, name).headline).toBe('There are no rated drivers for 2024 yet.')
  })
  it('thin: nobody has enough races', () => {
    const t = eraTakeaway([row('AAA', -0.3, 0.05, 3)], 2024, name)
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/No driver has enough races.*Name AAA/)
  })
  it('tie', () => {
    const t = eraTakeaway([row('AAA', -0.3), row('BBB', -0.298), row('CCC', 0.1)], 2024, name)
    expect(t.headline).toBe('Too close to call: Name AAA and Name BBB had the biggest margins over a teammate in 2024.')
  })
  it('clear leader whose range nobody reaches', () => {
    const t = eraTakeaway([row('AAA', -0.98, 0.21, 22), row('BBB', -0.33, 0.21)], 2025, name)
    expect(t.headline).toBe('Name AAA had the biggest margin over a teammate in 2025: about 0.98s a lap.')
    expect(t.detail).toContain('0.77s to 1.19s faster, from 22 races.')
  })
  it('overlapping ranges are too close to call', () => {
    const t = eraTakeaway([row('AAA', -0.36, 0.2), row('BBB', -0.25, 0.2), row('CCC', 0.4, 0.1)], 2024, name)
    expect(t.headline).toBe('Too close to call in 2024: Name AAA has the biggest margin over a teammate, about 0.36s a lap, but Name BBB could be level.')
  })
  it('counts many challengers instead of listing them', () => {
    const t = eraTakeaway([row('AAA', -0.3, 0.3), row('BBB', -0.2), row('CCC', -0.15), row('DDD', -0.1)], 2024, name)
    expect(t.headline).toContain('but 3 other drivers could be level.')
  })
  it('single driver, with a range that includes zero', () => {
    const t = eraTakeaway([row('AAA', -0.1, 0.2)], 2024, name)
    expect(t.headline).toContain('Name AAA had the biggest margin')
    expect(t.detail).toContain('That range includes no gap at all.')
  })
  it('nobody faster than a teammate', () => {
    expect(eraTakeaway([row('AAA', 0.1), row('BBB', 0.3)], 2024, name).headline).toBe('No rated driver was faster than their teammate in 2024.')
  })
})

describe('likelyRange', () => {
  it('words each side of zero', () => {
    expect(likelyRange(0.1, 0.3)).toBe('0.10s to 0.30s slower')
    expect(likelyRange(-0.1, 0.3)).toBe('0.10s faster to 0.30s slower')
  })
})
