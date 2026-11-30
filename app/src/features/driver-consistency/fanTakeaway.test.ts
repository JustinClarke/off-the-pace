import { describe, it, expect } from 'vitest'
import { aggregateByDriver, consistencyTakeaway, type DriverSpread } from './fanTakeaway'
import type { ConsistencyPoint } from './transform'

const point = (driver_id: string, stddev_s: number, clean_lap_count: number, mean_s = 0, constructor_id = 'Team A'): ConsistencyPoint => ({
  driver_id, stddev_s, clean_lap_count, mean_s, constructor_id, quadrant: 'fast-consistent',
})
const driver = (driver_id: string, spread_s: number, races = 20): DriverSpread => ({ driver_id, spread_s, mean_s: 0, races, laps: races * 40, teams: ['Team A'] })
const name = (c: string) => `Name ${c}`

describe('aggregateByDriver', () => {
  it('weights each race by its clean laps and counts races and teams', () => {
    const rows = aggregateByDriver([point('AAA', 0.4, 30, -0.2), point('AAA', 0.8, 10, 0.2, 'Team B'), point('BBB', 0.3, 20)])
    expect(rows.map((r) => r.driver_id)).toEqual(['BBB', 'AAA'])
    expect(rows[1].spread_s).toBeCloseTo(0.5)
    expect(rows[1].mean_s).toBeCloseTo(-0.1)
    expect(rows[1]).toMatchObject({ races: 2, laps: 40, teams: ['Team A', 'Team B'] })
  })
  it('ignores rows with no laps or no value', () => {
    expect(aggregateByDriver([point('AAA', 0.4, 0), point('BBB', Number.NaN, 20)])).toEqual([])
    expect(aggregateByDriver([])).toEqual([])
  })
})

describe('consistencyTakeaway', () => {
  it('empty', () => {
    expect(consistencyTakeaway([], 2025, name).headline).toBe('There are no consistency figures for 2025 yet.')
  })
  it('thin: nobody has three races', () => {
    const t = consistencyTakeaway([driver('AAA', 0.4, 2), driver('BBB', 0.6, 1)], 2025, name)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('No driver has 3 races in 2025 yet. Name AAA looks steadiest so far.')
  })
  it('tie', () => {
    const t = consistencyTakeaway([driver('AAA', 0.532), driver('BBB', 0.535), driver('CCC', 0.8)], 2025, name)
    expect(t.headline).toBe('Name AAA and Name BBB were level as the most consistent in 2025: lap times typically varied by about 0.53s.')
  })
  it('clear leader, skipping a steadier driver with too few races', () => {
    const t = consistencyTakeaway([driver('THN', 0.1, 2), driver('AAA', 0.532), driver('BBB', 0.556)], 2025, name)
    expect(t.headline).toBe('Name AAA was the most consistent in 2025: their lap times typically varied by about 0.53s.')
    expect(t.detail).toContain('Over 20 races. Next steadiest: Name BBB, about 0.56s.')
  })
  it('single', () => {
    const t = consistencyTakeaway([driver('AAA', 0.5)], 2025, name)
    expect(t.headline).toContain('Name AAA was the most consistent')
    expect(t.detail).not.toContain('Next steadiest')
  })
})
