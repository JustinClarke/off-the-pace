// Bronze, silver and gold: lap times worked out from the coach's plan for this car, never from a real driver's lap.
// Everything is held to the thousandth, as shown on screen, so a lap that reads the same as a target has earned it.
import { PLAN_TIMES } from './planTimes'
import type { CoachPlan } from './types'

export type Medal = 'bronze' | 'silver' | 'gold'
/** Easiest first. */
export const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold']
export const MEDAL_NAME: Record<Medal, string> = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' }

/** Share of the plan's own lap time. Retune here and nowhere else. A driver who copies the coach laps at 1.00 to 1.02. */
export const SHARE: Record<Medal, number> = { bronze: 1.06, silver: 1.01, gold: 0.98 }
/** Seconds: a medal further off than this is approached one step at a time. */
export const STEP_S = 1
/** With every medal earned, the next target is this far under your best. */
export const PAST_GOLD_S = 0.5

/** Seconds. */
export type Targets = Record<Medal, number>

/** To the thousandth, the same way fmtLapTime rounds. */
const ms = (s: number) => Math.round(s * 1000)
const tidy = (s: number) => ms(s) / 1000

/** The plan's own lap, seconds. */
export function planTime(plan: Pick<CoachPlan, 'n' | 'step' | 'v'>): number {
  let t = 0
  for (let i = 0; i < plan.n; i++) t += plan.step / plan.v[i]
  return tidy(t)
}

export const targetsFrom = (planS: number): Targets => ({ bronze: tidy(planS * SHARE.bronze), silver: tidy(planS * SHARE.silver), gold: tidy(planS * SHARE.gold) })

/** For a loaded track: always its real plan. */
export const targetsOf = (plan: Pick<CoachPlan, 'n' | 'step' | 'v'>): Targets => targetsFrom(planTime(plan))

/** For lists, where no plan is loaded. null = a track the table does not know. */
export function listedTargets(raceId: string): Targets | null {
  const t = PLAN_TIMES[raceId]
  return t > 0 ? targetsFrom(t) : null
}

/** The best medal this lap is worth, or null. */
export function medalFor(t: Targets, lapS: number | null | undefined): Medal | null {
  if (lapS == null || !(lapS > 0)) return null
  for (let i = MEDALS.length - 1; i >= 0; i--) if (ms(lapS) <= ms(t[MEDALS[i]])) return MEDALS[i]
  return null
}

/** The medal this lap has just added, or null. `beforeS` = the best before it. */
export function medalWon(t: Targets, beforeS: number | null, lapS: number): Medal | null {
  const now = medalFor(t, lapS)
  const had = medalFor(t, beforeS)
  return now && (!had || MEDALS.indexOf(now) > MEDALS.indexOf(had)) ? now : null
}

export interface NextTarget {
  timeS: number
  /** The medal this time earns; null for a step on the way to one, or past gold. */
  medal: Medal | null
  /** Seconds to find from the best lap; null before there is one. */
  gapS: number | null
}

export function nextTarget(t: Targets, bestS: number | null): NextTarget {
  if (bestS == null) return { timeS: t.bronze, medal: 'bronze', gapS: null }
  const have = medalFor(t, bestS)
  const next = MEDALS[have ? MEDALS.indexOf(have) + 1 : 0]
  const to = (timeS: number, medal: Medal | null): NextTarget => ({ timeS, medal, gapS: (ms(bestS) - ms(timeS)) / 1000 })
  if (!next) return to(tidy(bestS - PAST_GOLD_S), null)
  return ms(bestS) - ms(t[next]) > ms(STEP_S) ? to(tidy(bestS - STEP_S), null) : to(t[next], next)
}
