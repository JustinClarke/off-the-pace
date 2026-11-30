// Fan headline for the Corner-Phase Skill page. Each phase value is seconds a corner against the other driver in the
// same car (mart_corner_skill_driver): negative = quicker. A phase's score is blank when a driver has too few corners
// measured for it, and such a driver is left out of that phase. Pure; see fanTakeaway.test.ts.
import { joinNames, pickLeader, rankBy, type LeaderOutcome } from '../../ui/fan'
import type { CornerPhaseResult } from './transform'

export type PhaseKey = 'entry' | 'apex' | 'exit'

export interface Phase {
  key: PhaseKey
  title: string
  /** "on the way into corners" */
  where: string
  /** Seconds a corner, rounded to what is shown. Null when the phase score is withheld for this driver. */
  value: (r: CornerPhaseResult) => number | null
}

const shown = (score: number | null, seconds: number | null): number | null =>
  score === null || score === undefined || seconds === null || !Number.isFinite(seconds) ? null : Number(seconds.toFixed(3))

export const PHASES: Phase[] = [
  { key: 'entry', title: 'Braking, on the way in', where: 'on the way into corners', value: (r) => shown(r.braking_skill_z, r.braking_skill_s) },
  { key: 'apex', title: 'Apex, mid-corner', where: 'at the apex', value: (r) => shown(r.mid_corner_skill_z, r.mid_corner_skill_s) },
  { key: 'exit', title: 'Exit, on the way out', where: 'on the way out', value: (r) => shown(r.exit_skill_z, r.exit_skill_s) },
]

/** Drivers with a score for the phase, quickest first. */
export function rankPhase(rows: CornerPhaseResult[], phase: Phase): CornerPhaseResult[] {
  return rankBy(rows, phase.value, 'lower')
}

export function phaseLeader(rows: CornerPhaseResult[], phase: Phase): LeaderOutcome<CornerPhaseResult> {
  return pickLeader(rows, phase.value, { better: 'lower' })
}

/** "0.101s quicker", "0.020s slower" or "level" (seconds a corner; negative = quicker). */
export function cornerGap(v: number): string {
  const r = Number(v.toFixed(3))
  if (r === 0) return 'level'
  return `${Math.abs(r).toFixed(3)}s ${r < 0 ? 'quicker' : 'slower'}`
}

export interface CornerTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const CAVEAT = 'Each driver is compared with the other driver in the same car, so this shows who had the biggest edge over a teammate, not who was quickest outright.'

export function cornerTakeaway(rows: CornerPhaseResult[], season: number, name: (code: string) => string): CornerTakeaway {
  // Group phases by who leads them, so one driver is named once.
  const groups = new Map<string, { names: string[]; where: string[] }>()
  const missing: string[] = []
  for (const phase of PHASES) {
    const o = phaseLeader(rows, phase)
    const leaders = o.kind === 'tie' ? o.tied : o.kind === 'clear' || o.kind === 'single' ? [o.leader] : []
    // A "best" who is not quicker than their teammate is not an edge worth naming.
    if (!leaders.length || phase.value(leaders[0])! >= 0) {
      missing.push(phase.where)
      continue
    }
    const key = leaders.map((r) => r.driver_id).join('|')
    const g = groups.get(key) ?? { names: leaders.map((r) => name(r.driver_id)), where: [] }
    g.where.push(phase.where)
    groups.set(key, g)
  }
  if (!groups.size) {
    return {
      headline: `There is no clear corner leader to name for ${season}.`,
      detail: `Drivers need enough measured corners and an edge over their teammate. Try another season. ${CAVEAT}`,
      thin: false,
    }
  }
  const clauses = [...groups.values()].map((g) => {
    const verb = g.names.length > 1 ? 'were level as best' : 'was best'
    const where = g.where.length === PHASES.length ? 'in all three parts of a corner' : joinNames(g.where)
    return `${joinNames(g.names)} ${verb} ${where}`
  })
  const gaps = missing.length ? ` No leader is named ${joinNames(missing)}.` : ''
  return {
    headline: `Against their own teammates in ${season}, ${clauses.length > 2 ? `${clauses.slice(0, -1).join(', ')} and ${clauses.at(-1)}` : clauses.join(' and ')}.`,
    detail: `${CAVEAT}${gaps}`,
    thin: false,
  }
}
