import { describe, it, expect } from 'vitest'
import { teamAverageTakeaway } from './fanTakeaway'
import { transform } from './transform'
import type { TeamAverageEntry } from './transform'

const row = (constructor: string, car_s: number | null): TeamAverageEntry => ({
  rank: car_s === null ? null : 1, constructor, drivers: 2, laps: 1000, car_s,
  constructor_measured_laps_n: car_s === null ? 0 : 900, constructor_filled_share: 0.1,
  dirty_air_s: null, n_dirty_air_laps: 0, driver_skill_s: 0,
})

describe('teamAverageTakeaway', () => {
  it('empty: no rows, or no team with a reading', () => {
    expect(teamAverageTakeaway([], 2025).headline).toBe('No team has a car reading for 2025 yet.')
    expect(teamAverageTakeaway([row('Williams', null)], 2025).detail).toContain('does not mean zero')
  })

  it('single reading is flagged', () => {
    const t = teamAverageTakeaway([row('McLaren', -0.3), row('Williams', null)], 2025)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('McLaren is the only team with a car reading for 2025.')
    expect(t.detail).toContain('0.30s a lap faster than the field')
  })

  it('tie', () => {
    const t = teamAverageTakeaway([row('McLaren', -0.3), row('Ferrari', -0.301), row('Williams', 0.2)], 2025)
    expect(t.headline).toContain('are level for the fastest car')
    expect(t.headline).toContain('McLaren')
    expect(t.headline).toContain('Ferrari')
  })

  it('clear leader, ignoring a team with no reading', () => {
    const t = teamAverageTakeaway([row('McLaren', -0.4), row('red_bull', -0.25), row('Williams', null)], 2025)
    expect(t.headline).toBe('McLaren had the fastest car in 2025 on average, about 0.15s a lap clear of Red Bull.')
    expect(t.detail).toContain('rough guide')
  })

  it('all positive: the fastest car is still slower than the field', () => {
    const t = teamAverageTakeaway([row('McLaren', 0.1), row('Ferrari', 0.4)], 2025)
    expect(t.headline).toContain('McLaren had the fastest car')
    expect(t.detail).toContain('0.10s a lap slower than the field')
  })

  it('works from transformed query rows', () => {
    const base = {
      drivers_n: 2, laps_n: 100, constructor_filled_share: 0, avg_dirty_air_tax_s: null, n_dirty_air_laps: 0, avg_driver_skill_residual_s: 0,
    }
    const entries = transform([
      { ...base, constructor_id: 'McLaren', avg_car_component_s: -0.5, constructor_measured_laps_n: 100 },
      { ...base, constructor_id: 'Ferrari', avg_car_component_s: -0.2, constructor_measured_laps_n: 100 },
    ])
    expect(teamAverageTakeaway(entries, 2024).headline).toContain('about 0.30s a lap clear of Ferrari')
  })
})
