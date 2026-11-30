// Fan headline for the tyre cliff page: how many stints ran past the tyre age where the model expects the sharp drop.
// Both views count stints; Fan view also shows how far each one ran. Neither estimates a survival curve.
// A stint with no cliff reading is counted apart, never as "did not reach it". Pure; see fanTakeaway.test.ts.
import { plural } from '../../ui/fan'
import { BORROWED_ESTIMATE_LABEL, CLIFF_ESTIMATE_LABEL, UNKNOWN_SOURCE_LABEL, formatOnsetRange, type CliffOnsetDisplay } from '../shared/cliffEstimate'
import { compoundName } from './fanCompounds'

/** Fewer clean stints than this and a share moves in big steps: too few to say much. */
export const MIN_STINTS = 5

export interface CompoundSurvival {
  compound: string
  /** Stints whose cliff status is known. */
  stints: number
  /** Stints that ran past the expected cliff before they ended. */
  cliffed: number
  /** Longest of the stints whose status is known. */
  longestLap: number
  /** Stints with no cliff reading, left out of every figure above. */
  unknown: number
}

export function summariseCompound(compound: string, stints: { stint_length: number; cliffed: boolean | null }[]): CompoundSurvival {
  const known = stints.filter((s) => s.cliffed !== null)
  return {
    compound,
    stints: known.length,
    cliffed: known.filter((s) => s.cliffed).length,
    longestLap: known.length ? Math.max(...known.map((s) => s.stint_length)) : 0,
    unknown: stints.length - known.length,
  }
}

/** The model's expected cliff lap in words, keeping the page's source note. */
export function onsetSentence(onset: CliffOnsetDisplay | null): string {
  if (!onset) return ''
  if (onset.kind === 'estimate') {
    const where = onset.range ? `around ${formatOnsetRange(onset.range)}` : 'at a lap it cannot pin down'
    return `The tyre model expects the cliff here ${where} (${CLIFF_ESTIMATE_LABEL}).`
  }
  const note = onset.borrowed ? ` (${BORROWED_ESTIMATE_LABEL})` : onset.unknown ? ` (${UNKNOWN_SOURCE_LABEL})` : ''
  return `The tyre model expects the cliff here at about lap ${onset.lap} on the tyres${note}.`
}

export interface SurvivalTakeaway {
  headline: string
  detail: string
  thin: boolean
}

export function survivalTakeaway(selected: string, all: CompoundSurvival[], onset: CliffOnsetDisplay | null): SurvivalTakeaway {
  const name = compoundName(selected)
  const mine = all.find((c) => c.compound === selected)
  if (!mine || mine.stints === 0) {
    return mine?.unknown
      ? { headline: `It is not known whether any ${name} stint here reached the tyre cliff.`, detail: 'No tyre age is recorded for them. Try another tyre or another race.', thin: false }
      : { headline: `There are no clean ${name} stints to read for this race.`, detail: 'Try another tyre or another race.', thin: false }
  }
  const basis = 'A stint counts once it runs past that tyre age. It is the model\u2019s marker, not a drop measured on the stopwatch.'
  const missing = mine.unknown
    ? `${plural(mine.unknown, `more ${name} stint`)} ${mine.unknown === 1 ? 'has' : 'have'} no recorded tyre age and ${mine.unknown === 1 ? 'is' : 'are'} not counted either way.`
    : ''
  const withAge = mine.unknown ? ' with a recorded tyre age' : ''
  const share = `${mine.cliffed} of ${mine.stints}`
  if (mine.stints < MIN_STINTS) {
    return {
      headline: `Only ${plural(mine.stints, `clean ${name} stint`)}${withAge} here: too few to say much about the cliff.`,
      detail: [`${share} ran past it.`, onsetSentence(onset), missing].filter(Boolean).join(' '),
      thin: true,
    }
  }
  if (mine.cliffed === 0) {
    return {
      headline: mine.unknown
        ? `None of the ${mine.stints} ${name} stints${withAge} ran far enough to reach the tyre cliff.`
        : `No ${name} stint in this race ran far enough to reach the tyre cliff.`,
      detail: [`The longest ran to lap ${mine.longestLap} on the tyres.`, onsetSentence(onset), missing].filter(Boolean).join(' '),
      thin: false,
    }
  }
  const who = mine.cliffed === mine.stints ? `All ${mine.stints}` : share
  return {
    headline: `${who} ${name} stints${withAge} ran long enough to reach the tyre cliff, the model estimates.`,
    detail: [onsetSentence(onset), basis, missing].filter(Boolean).join(' '),
    thin: false,
  }
}
