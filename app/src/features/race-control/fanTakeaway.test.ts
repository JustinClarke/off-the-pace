import { describe, it, expect } from 'vitest'
import { countByKind, ownHistoryNote, raceControlTakeaway, venueNote } from './fanTakeaway'
import { hazardContext, transform } from './transform'
import type { CautionLapRow, HazardRow } from './queries'

const race = (laps: number, under: Record<number, CautionLapRow['caution_status']> = {}) =>
  transform(Array.from({ length: laps }, (_, i) => ({ lap_number: i + 1, caution_status: under[i + 1] ?? 'green', race_laps: laps })))

const hz = (over: Partial<HazardRow> = {}): HazardRow => ({
  circuit_slug: 'x', season: 2025, prior_races_n: 7, prior_racing_laps: 400,
  sc_hazard_per_lap_shrunk: 0.014, vsc_hazard_per_lap_shrunk: 0.009, any_hazard_per_lap_shrunk: 0.0237, ...over,
})

describe('raceControlTakeaway', () => {
  it('empty', () => {
    expect(raceControlTakeaway(null).headline).toMatch(/no lap-by-lap record/)
    expect(raceControlTakeaway(race(0)).headline).toMatch(/no lap-by-lap record/)
  })
  it('ran green', () => {
    expect(raceControlTakeaway(race(58)).headline).toBe(
      'This race ran green all the way: no safety car, virtual safety car or red flag on any of its 58 laps.',
    )
  })
  it('counts periods, not laps, and says when a kind did not happen', () => {
    const r = race(57, { 1: 'safety_car', 2: 'safety_car', 30: 'safety_car' })
    expect(countByKind(r)).toEqual({ safety_car: 2, vsc: 0, red_flag: 0 })
    expect(raceControlTakeaway(r).headline).toBe(
      'This race had 2 safety car periods and no virtual safety car periods; 3 of 57 laps were under caution.',
    )
  })
  it('includes red flags and singulars', () => {
    expect(raceControlTakeaway(race(50, { 4: 'red_flag' })).headline).toBe(
      'This race had no safety car periods, no virtual safety car periods and 1 red flag period; 1 of 50 laps was under caution.',
    )
    expect(raceControlTakeaway(race(50, { 4: 'vsc', 5: 'safety_car' })).headline).toContain(
      '1 safety car period and 1 virtual safety car period; 2 of 50',
    )
  })
})

describe('venueNote', () => {
  it('no row: nothing', () => {
    expect(venueNote(hazardContext([]), 2025)).toBeNull()
  })
  it('unmeasurable is not zero', () => {
    const nul = hz({ any_hazard_per_lap_shrunk: null, prior_races_n: 0, prior_racing_laps: 0 })
    expect(venueNote(hazardContext([nul]), 2018)?.detail).toContain('2018 is the first season')
    const later = venueNote(hazardContext([nul]), 2024)
    expect(later?.detail).toContain('no earlier season')
    expect(later?.detail).toContain('not zero')
    expect(later?.measured).toBe(false)
  })
  it('measured, with the not-a-forecast caveat', () => {
    const v = venueNote(hazardContext([hz()]), 2025)
    expect(v?.headline).toBe('About 2.4 caution periods start per 100 racing laps here, estimated from 7 earlier races.')
    expect(v?.detail).toContain('not a forecast')
  })
  it('one earlier race and no earlier race', () => {
    expect(venueNote(hazardContext([hz({ prior_races_n: 1 })]), 2025)?.headline).toContain('from 1 earlier race.')
    expect(venueNote(hazardContext([hz({ prior_races_n: 0, prior_racing_laps: 0 })]), 2025)?.headline).toContain('average across all tracks')
  })
  it('words the own-history share', () => {
    expect(ownHistoryNote(hazardContext([hz({ prior_racing_laps: 100 })]))).toBe(
      "About 14% of the figure comes from this track's own history and the rest from the average of all tracks, so it is mostly the average across all circuits.",
    )
    expect(ownHistoryNote(hazardContext([hz({ prior_racing_laps: 600 })]))).toContain('substantial share')
  })
})
