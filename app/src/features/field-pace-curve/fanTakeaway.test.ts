import { describe, it, expect } from 'vitest'
import { fieldPaceTakeaway, fmtLapTime, greenLaps, paceChart, type FanPaceRow } from './fanTakeaway'

const row = (lap_number: number, s: number | null, over: Partial<FanPaceRow> = {}): FanPaceRow => ({
  lap_number, field_pace_smoothed_s: s, is_neutralised_lap: false, is_restart_adjacent_lap: false, rainfall_flag: false, ...over,
})

describe('greenLaps', () => {
  it('drops neutralised, restart-adjacent and unmeasured laps', () => {
    const rows = [row(6, 88), row(3, 99, { is_restart_adjacent_lap: true }), row(4, 120, { is_neutralised_lap: true }), row(5, null)]
    expect(greenLaps(rows)).toEqual([{ lap: 6, s: 88 }])
  })
})

describe('fieldPaceTakeaway', () => {
  it('empty', () => {
    expect(fieldPaceTakeaway([]).headline).toMatch(/no green-flag lap/)
    expect(fieldPaceTakeaway([row(3, null)]).headline).toMatch(/no green-flag lap/)
  })
  it('thin: one lap', () => {
    const t = fieldPaceTakeaway([row(3, 87.15)])
    expect(t.thin).toBe(true)
    expect(t.detail).toContain('1:27.15')
  })
  it('level', () => {
    expect(fieldPaceTakeaway([row(3, 87.001), row(58, 87)]).headline).toMatch(/about as quick/)
  })
  it('faster, using the first and last green laps', () => {
    const t = fieldPaceTakeaway([row(1, 100, { is_restart_adjacent_lap: true }), row(3, 87.153), row(58, 86.166)])
    expect(t.headline).toBe('The field was about 0.98s a lap faster on the last green-flag lap than on the first.') // 1:27.15 to 1:26.17
    expect(t.detail).toMatch(/^Comparing lap 3 with lap 58/)
    expect(t.detail).not.toMatch(/Rain/)
  })
  it('slower, with rain noted', () => {
    const t = fieldPaceTakeaway([row(3, 80, { rainfall_flag: true }), row(40, 81.2)])
    expect(t.headline).toContain('1.20s a lap slower')
    expect(t.detail).toContain('Rain was recorded')
  })
})

describe('paceChart', () => {
  it('measures from the quickest drawn lap and leaves gaps', () => {
    const c = paceChart([row(3, 88), row(4, 120, { is_neutralised_lap: true }), row(6, 87)])
    expect(c.quickest).toEqual({ lap: 6, s: 87 })
    expect(c.points.map((p) => [p.x, p.y])).toEqual([[3, 1], [4, null], [5, null], [6, 0]])
  })
  it('empty', () => {
    expect(paceChart([]).points).toEqual([])
  })
})

describe('fmtLapTime', () => {
  it('formats and rounds across the minute', () => {
    expect([fmtLapTime(87.153), fmtLapTime(119.999), fmtLapTime(65.04), fmtLapTime(59.8)]).toEqual(['1:27.15', '2:00.00', '1:05.04', '59.80s'])
  })
})
