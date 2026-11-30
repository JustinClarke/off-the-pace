// Fan headline for the Driver Workload page. The data has four separate measures and no combined workload score, so
// none is made up here: the headline says who topped the most measures, or says that no single driver did.
// Pure; see fanTakeaway.test.ts.
import { fasterSlower, joinNames, pickLeader, plural, type LeaderOutcome } from '../../ui/fan'
import type { WorkloadRow } from './queries'

/** The query's own floor: 50 counted laps in the season. */
export const MIN_LAPS = 50

export type MeasureKey = 'traffic' | 'tyreAge' | 'dropOff' | 'push'

export interface Measure {
  key: MeasureKey
  /** Chip and tile label. */
  label: string
  /** Section title: what the reader learns. */
  title: string
  /** How to read the bars. */
  subtitle: string
  /** The value rounded to what is shown, so drivers who read the same are level. */
  value: (r: WorkloadRow) => number | null
  format: (v: number) => string
  /** "spent the most laps close behind another car" */
  did: string
  /** Stat tile label. Default "Most: <label>". */
  tile?: string
  /** False when topping the measure is not "more workload", so it does not count towards anyone's total. */
  counts?: boolean
}

const round = (v: number | null, dp: number): number | null => (v === null || !Number.isFinite(v) ? null : Number(v.toFixed(dp)))

export const MEASURES: Measure[] = [
  {
    key: 'traffic',
    label: 'Traffic',
    title: 'Who spent the most laps close behind another car',
    subtitle: 'Share of counted laps within 1.5 seconds of the car ahead. Longer bar = more traffic.',
    value: (r) => round(r.avg_dirty_air_share, 2),
    format: (v) => `${Math.round(v * 100)}%`,
    did: 'spent the most laps close behind another car',
  },
  {
    key: 'tyreAge',
    label: 'Tyre age',
    title: 'Who raced on the oldest tyres',
    subtitle: 'Average age of the tyres on counted laps, in laps. Longer bar = older tyres.',
    value: (r) => round(r.avg_stint_age_laps, 1),
    format: (v) => `${v.toFixed(1)} laps`,
    did: 'raced on the oldest tyres',
  },
  {
    key: 'dropOff',
    label: 'Tyre drop-off',
    title: 'Whose tyres most often looked to be giving up',
    subtitle: 'Share of counted laps flagged as a sudden loss of pace on worn tyres. Longer bar = flagged more often.',
    value: (r) => round(r.cliff_flag_pct, 1),
    format: (v) => `${v.toFixed(1)}%`,
    did: 'had the most laps where the tyres looked to be giving up',
  },
  {
    key: 'push',
    label: 'Pushing',
    title: 'Who pushed hardest compared with their own earlier laps',
    subtitle: 'Each lap against the earlier laps on the same tyres, fuel weight allowed for. Further right = pushing harder.',
    // Positive = faster than the earlier laps of the same run.
    value: (r) => round(r.avg_push_residual, 2),
    format: (v) => fasterSlower(-v),
    did: 'pushed hardest against their own earlier laps',
  },
]

/** The pushing measure when nobody averaged faster than their own earlier laps: the top spot is the smallest fade. */
const FADE: Partial<Measure> = {
  label: 'Pace held up',
  title: 'Whose pace held up best against their own earlier laps',
  subtitle: 'Each lap against the earlier laps on the same tyres, fuel weight allowed for. Every driver averaged slower; a shorter bar to the left = pace held up better.',
  did: 'held their pace best against their own earlier laps',
  tile: 'Smallest fade',
  counts: false,
}

/** The measures worded for these rows: "pushed hardest" is only said when somebody was actually faster. */
export function measuresFor(rows: WorkloadRow[]): Measure[] {
  const pushed = rows.some((r) => r.total_laps >= MIN_LAPS && (round(r.avg_push_residual, 2) ?? 0) > 0)
  return pushed ? MEASURES : MEASURES.map((m) => (m.key === 'push' ? { ...m, ...FADE } : m))
}

export interface MeasureLead {
  measure: Measure
  outcome: LeaderOutcome<WorkloadRow>
}

export function measureLeaders(rows: WorkloadRow[]): MeasureLead[] {
  return measuresFor(rows).map((measure) => ({
    measure,
    outcome: pickLeader(rows, measure.value, { better: 'higher', eligible: (r) => r.total_laps >= MIN_LAPS }),
  }))
}

export interface WorkloadTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const MEANING = 'Workload here means four things from race laps: traffic, tyre age, signs of tyres giving up, and pushing. There is no single combined score, and it does not measure physical effort.'
const NO_PUSH = ' Nobody averaged faster than in their earlier laps, so no hardest pusher is counted.'

export function workloadTakeaway(rows: WorkloadRow[], season: number, name: (code: string) => string): WorkloadTakeaway {
  const leads = measureLeaders(rows)
  if (leads.every((l) => l.outcome.kind === 'empty')) {
    return { headline: `There is no workload data for ${season} yet.`, detail: 'Try another season.', thin: false }
  }
  if (leads.every((l) => l.outcome.kind === 'empty' || l.outcome.kind === 'thin')) {
    return {
      headline: `No driver has enough laps in ${season} to compare workloads.`,
      detail: `A driver needs at least ${MIN_LAPS} counted laps. ${MEANING}`,
      thin: true,
    }
  }
  const counted = leads.filter((l) => l.measure.counts !== false)
  const meaning = counted.length < leads.length ? `${MEANING}${NO_PUSH}` : MEANING
  // Outright leads only: a shared top spot does not count towards anyone's total.
  const wins = new Map<string, MeasureLead[]>()
  for (const l of counted) {
    if (l.outcome.kind !== 'clear' && l.outcome.kind !== 'single') continue
    const id = l.outcome.leader.driver_id
    wins.set(id, [...(wins.get(id) ?? []), l])
  }
  const ranked = [...wins.entries()].sort((a, b) => b[1].length - a[1].length)
  if (ranked.length && ranked[0][1].length >= 2 && ranked[0][1].length > (ranked[1]?.[1].length ?? 0)) {
    const [id, led] = ranked[0]
    return {
      headline: `${name(id)} topped ${led.length} of the ${counted.length} workload measures in ${season}.`,
      detail: `${name(id)} ${joinNames(led.map((l) => l.measure.did))}. ${meaning}`,
      thin: false,
    }
  }
  const first = leads.find((l) => l.outcome.kind !== 'empty' && l.outcome.kind !== 'thin')!
  const o = first.outcome
  const m = first.measure
  let example = ''
  if (o.kind === 'tie') {
    example = `${joinNames(o.tied.map((r) => name(r.driver_id)))} were level: they ${m.did} (${m.format(m.value(o.tied[0])!)}).`
  } else if (o.kind === 'clear' || o.kind === 'single') {
    example = `${name(o.leader.driver_id)} ${m.did}: ${m.format(m.value(o.leader)!)}, from ${plural(o.leader.total_laps, 'lap')}.`
  }
  return {
    headline: `No single driver had the heaviest workload in ${season}.`,
    detail: `${example} ${meaning}`,
    thin: false,
  }
}
