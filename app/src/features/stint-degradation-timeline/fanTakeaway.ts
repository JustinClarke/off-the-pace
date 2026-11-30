// Fan headline for the degradation timeline. The curve is the tyre model's expected pace loss against a new tyre,
// averaged over a race's stints; every figure is an estimate. Pure; see fanTakeaway.test.ts.
import { fmtSeconds, joinNames, pickLeader, plural } from '../../ui/fan'
import { BORROWED_ESTIMATE_LABEL, CLIFF_ESTIMATE_LABEL, UNKNOWN_SOURCE_LABEL, formatOnsetRange, type CliffOnsetDisplay } from '../shared/cliffEstimate'
import { compoundName } from '../tyre-cliff-survival/fanCompounds'
import type { DegradationProfileRow } from './queries'
import type { CompoundProfile } from './transform'

/** Fewer stints than this and one unusual stint moves the average too much to quote. */
export const MIN_STINTS = 5

export interface CompoundWear {
  compound: string
  /** Most stints seen at any one lap of the stint. */
  stints: number
  /** The last lap of the stint that at least half of those stints reached. */
  typicalLap: number
  /** Expected pace loss at that lap against a new tyre, in seconds a lap. */
  lossS: number
  onset: CliffOnsetDisplay | null
}

export function summariseWear(rows: DegradationProfileRow[], profiles: CompoundProfile[]): CompoundWear[] {
  return profiles.flatMap((p) => {
    const laps = rows.filter((r) => r.compound === p.compound && Number.isFinite(r.avg_pace_loss_s))
    if (!laps.length) return []
    const stints = Math.max(...laps.map((r) => r.lap_count))
    const typical = laps.filter((r) => r.lap_count >= stints / 2).reduce((a, b) => (b.lap_in_stint > a.lap_in_stint ? b : a))
    return [{ compound: p.compound, stints, typicalLap: typical.lap_in_stint, lossS: typical.avg_pace_loss_s, onset: p.cliffOnsetDisplay }]
  })
}

/** Where the model expects the cliff, keeping the page's source notes. Empty when it has nothing. */
export function cliffSentence(onset: CliffOnsetDisplay | null, subject = 'It'): string {
  if (!onset) return ''
  if (onset.kind === 'estimate') {
    const where = onset.range ? `around ${formatOnsetRange(onset.range)}` : 'at a lap it cannot pin down'
    return `${subject} expects the cliff, a much steeper drop, ${where} (${CLIFF_ESTIMATE_LABEL}).`
  }
  const note = onset.borrowed ? ` (${BORROWED_ESTIMATE_LABEL})` : onset.unknown ? ` (${UNKNOWN_SOURCE_LABEL})` : ''
  return `${subject} expects the cliff, a much steeper drop, from about lap ${onset.lap}${note}.`
}

const loss = (w: CompoundWear) => (Number(w.lossS.toFixed(2)) <= 0 ? 'no slower' : `about ${fmtSeconds(w.lossS)} a lap slower`)

export interface WearTakeaway {
  headline: string
  detail: string
  thin: boolean
  /** The compound the headline is about, for the chart's first pick. */
  lead: string | null
}

export function degradationTakeaway(wear: CompoundWear[]): WearTakeaway {
  const out = pickLeader(wear, (w) => w.stints, { better: 'higher', eligible: (w) => w.stints >= MIN_STINTS })
  const basis = 'These are the tyre model’s expected figures, not stopwatch times.'
  switch (out.kind) {
    case 'empty':
      return {
        headline: 'There are no dry-tyre stints to follow in this race.',
        detail: 'It may have been wet, or have too few clean laps. Try another race.',
        thin: false,
        lead: null,
      }
    case 'thin':
      return {
        headline: `Too few stints in this race to say how fast the tyres faded.`,
        detail: `Best guess from ${plural(out.best.stints, `${compoundName(out.best.compound)} stint`)}: ${loss(out.best)} than new by lap ${out.best.typicalLap}. ${basis}`,
        thin: true,
        lead: out.best.compound,
      }
    case 'tie': {
      const names = joinNames(out.tied.map((w) => compoundName(w.compound)))
      const each = joinNames(out.tied.map((w) => `${compoundName(w.compound)} ${loss(w)} by lap ${w.typicalLap}`))
      return {
        headline: `${names} tyres were used equally: the model puts ${each}.`,
        detail: `Slower means compared with a new tyre of the same kind. ${basis}`,
        thin: false,
        lead: out.tied[0].compound,
      }
    }
    case 'single':
    case 'clear': {
      const w = out.leader
      return {
        headline: `The model puts ${compoundName(w.compound)} tyres ${loss(w)} than new by lap ${w.typicalLap} of a stint.`,
        detail: [
          `${compoundName(w.compound)} was the most-used dry tyre here, with ${plural(w.stints, 'stint')}.`,
          cliffSentence(w.onset),
          basis,
        ].filter(Boolean).join(' '),
        thin: false,
        lead: w.compound,
      }
    }
  }
}
