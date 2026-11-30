import { describe, it, expect } from 'vitest'
import { airByDriver, lapMapTakeaway, type DriverAir } from './fanTakeaway'
import { airLabel, fanLapGrid } from './fanHeatmap'
import type { LapAirStateRow } from './queries'

const d = (driver_id: string, dirty: number, measured = 58, laps = 58): DriverAir => ({ driver_id, dirty, measured, laps })
const name = (c: string) => `Name ${c}`
const lap = (driver_id: string, lap_number: number, state: string | null): LapAirStateRow => ({
  driver_id, lap_number, air_state_dominant: state as string, dirty_air_thermal_load_surface: 0.1, gap_ahead_min_s: null,
})

describe('airByDriver', () => {
  it('counts dirty and measured laps, never reading a missing state as clean', () => {
    const out = airByDriver([lap('AAA', 1, 'free_air'), lap('AAA', 2, null), lap('BBB', 1, 'dirty_air')])
    expect(out).toEqual([
      { driver_id: 'BBB', dirty: 1, measured: 1, laps: 1 },
      { driver_id: 'AAA', dirty: 0, measured: 1, laps: 2 },
    ])
  })
})

describe('lapMapTakeaway', () => {
  it('empty', () => {
    expect(lapMapTakeaway([], name).headline).toMatch(/no lap-by-lap/i)
  })
  it('thin: most laps unread', () => {
    const t = lapMapTakeaway([d('AAA', 0, 58), d('BBB', 0, 0), d('CCC', 0, 0)], name)
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/Too much of this race/)
    expect(t.detail).toContain('58 of 174 driver laps')
  })
  it('thin: a race with only a few laps names nobody', () => {
    const t = lapMapTakeaway([d('AAA', 3, 3, 3), d('BBB', 2, 3, 3)], name)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('Only 3 laps of this race are on record: too few to say who spent longest in dirty air.')
  })
  it('nobody in dirty air', () => {
    expect(lapMapTakeaway([d('AAA', 0), d('BBB', 0)], name).headline).toMatch(/No lap in this race reads/)
  })
  it('single', () => {
    const t = lapMapTakeaway([d('AAA', 4)], name)
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('Name AAA spent 4 of 58 laps in dirty air.')
  })
  it('tie', () => {
    const t = lapMapTakeaway([d('AAA', 20), d('BBB', 20, 57), d('CCC', 3)], name)
    expect(t.headline).toBe('Name AAA and Name BBB spent the most laps in dirty air: 20 each.')
    expect(t.detail).toContain('Name BBB 20 of 57')
  })
  it('many-way tie', () => {
    expect(lapMapTakeaway(['A', 'B', 'C', 'D'].map((c) => d(c, 2)), name).headline).toMatch(/^4 drivers are level/)
  })
  it('clear leader', () => {
    const t = lapMapTakeaway([d('BBB', 22), d('AAA', 23)], name)
    expect(t.headline).toBe('Name AAA spent the most laps in dirty air: 23 of 58.')
    expect(t.detail).toContain('Name BBB was next with 22 of 58.')
  })
})

describe('fanLapGrid', () => {
  it('draws one cell per read lap and leaves unread laps blank', () => {
    const g = fanLapGrid([lap('AAA', 2, 'dirty_air'), lap('AAA', 1, null), lap('BBB', 1, 'free_air')])
    expect(g.laps).toEqual([1, 2])
    expect(g.drivers.map((x) => x.driver_id)).toEqual(['AAA', 'BBB'])
    expect(g.cells.map((c) => [c.x, c.y])).toEqual([[1, 0], [0, 1]])
    expect(g.at.get('0,0')?.air_state_dominant).toBeNull()
  })
  it('words every state', () => {
    expect(airLabel('drs_train')).toBe('DRS queue')
    expect(airLabel(null)).toBe('No reading')
  })
})
