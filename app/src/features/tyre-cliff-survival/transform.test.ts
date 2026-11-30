import { describe, it, expect } from 'vitest'
import { findProfile, parseNStints, toCsvRows, transform } from './transform'
import type { StintSummaryRow } from './queries'

// A cliffed stint passed the cliff on its last lap unless cliff_lap says otherwise.
const makeStint = (overrides: Partial<StintSummaryRow>): StintSummaryRow => {
  const s = { stint_id: 'test_stint', driver_id: 'VER', stint_length: 20, cliffed: false, degradation_s: 0.5, ...overrides }
  return { ...s, cliff_lap: overrides.cliff_lap ?? (s.cliffed ? s.stint_length : null) }
}

describe('parseNStints', () => {
  it('parses correctly from standard notes', () => {
    expect(parseNStints('fitted from 12 stints via cox_km_survival')).toBe(12)
  })

  it('returns null for non-standard notes', () => {
    expect(parseNStints('insufficient data (0 stints); used class defaults')).toBeNull()
  })

  it('returns null for null input', () => {
    expect(parseNStints(null)).toBeNull()
  })
})

describe('transform', () => {
  it('returns no stints for empty input', () => {
    const result = transform(null, [], 'SOFT')
    expect(result.stintObservations).toHaveLength(0)
    expect(result.compound).toBe('SOFT')
    expect(result.actualStintCount).toBe(0)
  })

  it('maps profile metadata onto result', () => {
    const profile = {
      circuit_key: 'australian_grand_prix',
      compound_code: 'SOFT',
      season: 2023,
      compound_cliff_onset_laps: 18,
      compound_cliff_severity: 0.86,
      compound_wear_gradient: 0.07,
      compound_grip_peak: 1.03,
      compound_optimal_temp_low: 82,
      compound_optimal_temp_high: 108,
      fit_date: '2026-05-21',
      data_window: '2018_to_2024',
      notes: 'fitted from 33 stints via cox_km_survival',
      onset_source: 'fitted', gradient_source: 'fitted', severity_source: 'fitted',
      onset_iqr_low: 15, onset_iqr_high: 23,
    }
    const stints = [makeStint({ stint_length: 15, cliffed: false })]
    const result = transform(profile, stints, 'SOFT')
    expect(result.cliffOnsetLap).toBe(18)
    expect(result.cliffSeverity).toBe(0.86)
    expect(result.fitDate).toBe('2026-05-21')
    expect(result.dataWindow).toBe('2018_to_2024')
    expect(result.nStints).toBe(33)
    expect(result.cliffOnset).toEqual({ kind: 'measured', lap: 18 })
    expect(result.cliffSeverityIsEstimate).toBe(false)
  })

  it('shows a class_default onset as a range and flags a class_default severity', () => {
    const profile = {
      circuit_key: 'miami_grand_prix', compound_code: 'SOFT', season: 2024,
      compound_cliff_onset_laps: 22, compound_cliff_severity: 0.8, compound_wear_gradient: 0.05,
      compound_grip_peak: null, compound_optimal_temp_low: null, compound_optimal_temp_high: null,
      fit_date: null, data_window: null, notes: null,
      onset_source: 'class_default', gradient_source: 'class_default', severity_source: 'class_default',
      onset_iqr_low: 15, onset_iqr_high: 23,
    }
    const result = transform(profile, [], 'SOFT')
    expect(result.cliffOnset).toEqual({ kind: 'estimate', range: [15, 23] })
    expect(result.cliffSeverityIsEstimate).toBe(true)
  })

  it('builds one observation per stint', () => {
    const stints = [
      makeStint({ stint_id: 'a', driver_id: 'VER', stint_length: 18, cliffed: true, degradation_s: 1.2 }),
      makeStint({ stint_id: 'b', driver_id: 'HAM', stint_length: 22, cliffed: false, degradation_s: 0.9 }),
    ]
    const result = transform(null, stints, 'MEDIUM')
    expect(result.stintObservations).toHaveLength(2)
    expect(result.stintObservations[0]).toMatchObject({ endLap: 18, cliffed: true, degradation_s: 1.2, driver_id: 'VER' })
    expect(result.stintObservations[1]).toMatchObject({ endLap: 22, cliffed: false, degradation_s: 0.9, driver_id: 'HAM' })
  })
})

describe('unknown cliff status', () => {
  const result = transform(null, [
    makeStint({ stint_id: 'a', driver_id: 'VER', stint_length: 18, cliffed: true, cliff_lap: 12 }),
    makeStint({ stint_id: 'u', driver_id: 'TSU', stint_length: 24, cliffed: null, degradation_s: null }),
  ], 'HARD')

  it('keeps the stint apart from the ones with a reading', () => {
    expect(result.stintObservations.map(s => s.driver_id)).toEqual(['VER'])
    expect(result.unknownStints).toEqual([{ endLap: 24, driver_id: 'TSU' }])
    expect(result.actualStintCount).toBe(2)
  })

  it('exports empty cells for it, never false or 0', () => {
    expect(toCsvRows(result)).toEqual([
      { driver_id: 'VER', end_lap: 18, cliffed: true, cliff_lap: 12, degradation_s: '0.5000', compound: 'HARD' },
      { driver_id: 'TSU', end_lap: 24, cliffed: '', cliff_lap: '', degradation_s: '', compound: 'HARD' },
    ])
  })
})

describe('findProfile', () => {
  const row = (circuit_key: string, compound_code: string) => ({
    circuit_key, compound_code, season: 2023,
    compound_cliff_onset_laps: 18, compound_cliff_severity: 0.86, compound_wear_gradient: 0.07,
    compound_grip_peak: null, compound_optimal_temp_low: null, compound_optimal_temp_high: null,
    fit_date: null, data_window: null, notes: null,
    onset_source: 'fitted', gradient_source: 'fitted', severity_source: 'fitted',
    onset_iqr_low: 15, onset_iqr_high: 23,
  })
  const profiles = [row('australian_grand_prix', 'SOFT'), row('bahrain_grand_prix', 'SOFT')]

  it('matches on the circuit the race is held at', () => {
    expect(findProfile(profiles, 'bahrain_grand_prix', 'SOFT')?.circuit_key).toBe('bahrain_grand_prix')
  })

  it('does not treat a race id as a circuit key', () => {
    expect(findProfile(profiles, '2023_1', 'SOFT')).toBeNull()
  })

  it('is null when circuit, compound or profiles are missing', () => {
    expect(findProfile(profiles, null, 'SOFT')).toBeNull()
    expect(findProfile(profiles, 'bahrain_grand_prix', 'HARD')).toBeNull()
    expect(findProfile(undefined, 'bahrain_grand_prix', 'SOFT')).toBeNull()
  })
})
