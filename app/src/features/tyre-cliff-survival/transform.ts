import type { CompoundProfileRow, StintSummaryRow } from './queries'
import { cliffOnsetDisplay, isClassDefault } from '../shared/cliffEstimate'
import type { CliffOnsetDisplay } from '../shared/cliffEstimate'

/** One stint whose cliff status is known */
export interface StintObservation {
  /** Lap-in-stint at which the stint ended */
  endLap: number
  /** True if the stint ran past the expected cliff before it ended */
  cliffed: boolean
  /** Lap-in-stint of the first lap past the onset, when cliffed */
  cliffLap?: number
  /** Cumulative expected degradation (seconds) at stint end; null = unknown */
  degradation_s: number | null
  /** Driver code */
  driver_id?: string
}

export interface SurvivalTransformResult {
  /** Stints whose cliff status is known */
  stintObservations: StintObservation[]
  /** Stints with no cliff reading: counted apart, never as "did not reach it" */
  unknownStints: { endLap: number; driver_id?: string }[]
  /** Model fitted cliff onset lap (from dim_compounds_season) */
  cliffOnsetLap: number | null
  /** How to show the onset: one lap when measured, an IQR range (or label only) when class_default */
  cliffOnset: CliffOnsetDisplay | null
  /** Model fitted cliff severity (s) */
  cliffSeverity: number | null
  /** True when severity is the compound-class default (no data for this track) */
  cliffSeverityIsEstimate: boolean
  /** Fit provenance */
  fitDate: string | null
  dataWindow: string | null
  /** Number of stints used to fit the model (parsed from notes) */
  nStints: number | null
  /** Compound name */
  compound: string
  /** Number of actual stints in the selected race */
  actualStintCount: number
}

/**
 * Parses "fitted from N stints via ..." out of the notes field.
 * Returns null if the notes field doesn't match or is absent.
 */
/**
 * The compound profile for a race's circuit. Profiles are keyed by circuit
 * (dim_compounds_season.circuit_key = race_to_track.track_id), never by race id.
 */
export function findProfile(
  profiles: CompoundProfileRow[] | undefined,
  trackId: string | null,
  compound: string
): CompoundProfileRow | null {
  if (!profiles || !trackId || !compound) return null
  return profiles.find(p => p.circuit_key === trackId && p.compound_code === compound) ?? null
}

export function parseNStints(notes: string | null): number | null {
  if (!notes) return null
  const match = notes.match(/fitted from (\d+) stints/i)
  return match ? parseInt(match[1], 10) : null
}

export function transform(
  profile: CompoundProfileRow | null,
  stints: StintSummaryRow[],
  compound: string,
): SurvivalTransformResult {
  const stintObservations: StintObservation[] = stints.flatMap(s => s.cliffed === null ? [] : [{
    endLap: s.stint_length,
    cliffed: s.cliffed,
    cliffLap: s.cliff_lap ?? undefined,
    degradation_s: s.degradation_s,
    driver_id: s.driver_id ?? undefined,
  }])
  const unknownStints = stints
    .filter(s => s.cliffed === null)
    .map(s => ({ endLap: s.stint_length, driver_id: s.driver_id ?? undefined }))

  return {
    stintObservations,
    unknownStints,
    cliffOnsetLap: profile?.compound_cliff_onset_laps ?? null,
    cliffOnset: profile
      ? cliffOnsetDisplay(profile.compound_cliff_onset_laps, profile.onset_source, profile.onset_iqr_low, profile.onset_iqr_high)
      : null,
    cliffSeverity: profile?.compound_cliff_severity ?? null,
    cliffSeverityIsEstimate: isClassDefault(profile?.severity_source),
    fitDate: profile?.fit_date ?? null,
    dataWindow: profile?.data_window ?? null,
    nStints: profile ? parseNStints(profile.notes) : null,
    compound,
    actualStintCount: stints.length,
  }
}

export function toCsvRows(result: SurvivalTransformResult): Record<string, unknown>[] {
  const known = result.stintObservations.map(s => ({
    driver_id: s.driver_id ?? '',
    end_lap: s.endLap,
    cliffed: s.cliffed as boolean | '',
    cliff_lap: s.cliffLap ?? '',
    degradation_s: s.degradation_s?.toFixed(4) ?? '',
    compound: result.compound,
  }))
  const unknown = result.unknownStints.map(s => ({
    driver_id: s.driver_id ?? '',
    end_lap: s.endLap,
    cliffed: '' as const,
    cliff_lap: '',
    degradation_s: '',
    compound: result.compound,
  }))
  return [...known, ...unknown]
}
