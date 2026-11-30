import { describe, it, expect } from 'vitest'
import { driverSectors, fanSectorDriver, maxLaps, sectorDrivers, sectorTakeaway, type DriverSector, type SectorNo } from './fanTakeaway'
import { transform } from './transform'

const s = (sector: SectorNo, delta: number, laps = 50): DriverSector => ({
  sector,
  row: { rank: 1, driver_id: 'AAA', avg_pace_delta_s: delta, avg_skill_residual_s: 0, avg_total_explained_s: 0, avg_consistency_index: 0, lap_count: laps },
})
const run = (sectors: DriverSector[], max = 55) => sectorTakeaway(sectors, 'Ann', max)

describe('sectorTakeaway', () => {
  it('empty', () => {
    expect(run([]).headline).toMatch(/not enough timed laps/)
  })
  it('clear worst sector', () => {
    const t = run([s(1, 0.05), s(2, 0.214), s(3, -0.3)])
    expect(t.headline).toBe("Sector 2 cost Ann the most: about 0.21s a lap slower than the typical pace.")
    expect(t.thin).toBe(false)
    expect(t.detail).toContain('50 laps')
    // These are timed sector gaps, not a model's split.
    expect(`${t.headline} ${t.detail}`).not.toMatch(/model/)
  })
  it('tie', () => {
    expect(run([s(1, 0.2), s(2, -0.1), s(3, 0.2)]).headline).toBe("Sectors 1 and 3 cost Ann about equally: about 0.20s a lap each.")
  })
  it('single sector', () => {
    const t = run([s(3, 0.1)])
    expect(t.headline).toMatch(/^Sector 3, the only one/)
    expect(t.detail).toContain('Only 1 of the 3')
  })
  it('thin: far fewer laps than the rest', () => {
    const t = run([s(1, 0.1, 4), s(2, 0.3, 4)])
    expect(t.thin).toBe(true)
    expect(t.detail).toMatch(/hint/)
  })
  it('all faster than typical: names the biggest gain', () => {
    expect(run([s(1, -0.2), s(2, -0.1), s(3, -0.68)]).headline)
      .toBe('Ann lost no time in any sector compared, and gained most in sector 3: about 0.68s a lap.')
    expect(run([s(1, -0.2), s(2, -0.2)]).headline).toContain('sectors 1 and 2')
  })
  it('all level', () => {
    expect(run([s(1, 0), s(2, 0.001), s(3, -0.001)]).headline).toBe('Ann matched the typical pace in every sector compared.')
  })
})

describe('driver helpers', () => {
  const result = transform([
    { driver_id: 'AAA', sector: 1, avg_pace_delta_s: -0.1, avg_skill_residual_s: 0, avg_total_explained_s: 0, avg_consistency_index: 0, lap_count: 40 },
    { driver_id: 'BBB', sector: 2, avg_pace_delta_s: 0.1, avg_skill_residual_s: 0, avg_total_explained_s: 0, avg_consistency_index: 0, lap_count: 50 },
  ])
  it('lists drivers, their sectors and the lap maximum', () => {
    expect(sectorDrivers(result)).toEqual(['AAA', 'BBB'])
    expect(driverSectors(result, 'BBB').map((x) => x.sector)).toEqual([2])
    expect(maxLaps(result)).toBe(50)
  })
  it('defaults: pick, favourite, top row', () => {
    expect(fanSectorDriver('BBB', 'AAA', ['AAA', 'BBB'])).toBe('BBB')
    expect(fanSectorDriver('', 'BBB', ['AAA', 'BBB'])).toBe('BBB')
    expect(fanSectorDriver('ZZZ', 'YYY', ['AAA', 'BBB'])).toBe('AAA')
    expect(fanSectorDriver('', null, [])).toBe('')
  })
})
