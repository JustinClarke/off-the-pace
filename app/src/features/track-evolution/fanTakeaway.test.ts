import { describe, it, expect } from 'vitest'
import { trackTakeaway, trendEnds, vsAverage } from './fanTakeaway'
import type { MaybeCIPoint } from '../../ui/charts'

const pts = (...v: Array<[number, number | null]>): MaybeCIPoint[] => v.map(([x, y]) => ({ x, y, lo: y, hi: y }))

describe('trendEnds', () => {
  it('skips unmeasured laps and orders by lap', () => {
    expect(trendEnds(pts([9, -0.4], [1, null], [3, 0.5]))).toEqual({ first: { lap: 3, v: 0.5 }, last: { lap: 9, v: -0.4 }, n: 2 })
  })
})

describe('trackTakeaway', () => {
  it('empty: nothing measured', () => {
    expect(trackTakeaway(pts([1, null]), false).headline).toMatch(/could not be measured/)
  })
  it('thin: one measured lap', () => {
    const t = trackTakeaway(pts([4, 0.2], [5, null]), false)
    expect(t.thin).toBe(true)
    expect(t.detail).toBe('Only lap 4 has a reading.')
  })
  it('flat (the capped case)', () => {
    const t = trackTakeaway(pts([6, -0], [50, 0]), false)
    expect(t.headline).toBe('The model finds no steady speed-up over this race.')
    expect(t.detail).toContain('does not report a track getting slower')
  })
  it('faster', () => {
    const t = trackTakeaway(pts([3, 0.547], [58, -0.547]), false)
    expect(t.headline).toBe('Lap times trended about 1.10s a lap faster over the race, the model estimates.') // 0.55 slower to 0.55 faster, as the tiles read
    expect(t.detail).toMatch(/^Measured from lap 3 to lap 58\./)
    expect(t.detail).not.toMatch(/Rain/)
  })
  it('rain does not become a claim about the track', () => {
    const t = trackTakeaway(pts([23, 6.6], [52, -7.2]), true)
    expect(t.headline).toBe('Rain fell in this race, so this is not a track-grip figure: lap times trended about 13.80s a lap faster.')
    expect(t.detail).toContain('Rain was recorded')
  })
  it('slower, worded the right way round', () => {
    expect(trackTakeaway(pts([1, -0.2], [9, 0.2]), false).headline).toMatch(/0\.40s a lap slower/)
  })
  it('words a position against the average', () => {
    expect([vsAverage(0.547), vsAverage(-0.3), vsAverage(0.001)]).toEqual(['0.55s slower', '0.30s faster', 'level'])
  })
})
