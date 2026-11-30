// Fan readout for the simulator, built from the live SimulatorResult. Pure; see fanTakeaway.test.ts.
// The cliff lap is a single estimate from the lap-time model: it has no range. The only range the page has is the
// separate prediction model's laps-left figure, so it is worded as that and never attached to the cliff lap.
import { plural } from '../../ui/fan'
import type { SimulatorResult } from './transform'

/** Whether the separate prediction models (cliff odds, laps left) have answered. */
export type ModelStatus = 'ready' | 'loading' | 'offline'

export function modelStatus(fanLength: number, error: unknown, scoring: boolean): ModelStatus {
  if (error) return 'offline'
  if (fanLength > 0) return 'ready'
  return scoring ? 'loading' : 'offline'
}

export interface SimulatorTakeaway {
  headline: string
  detail: string
}

type ReadoutInput = Pick<
  SimulatorResult,
  | 'cliffOnsetLap' | 'stintLength' | 'currentLap' | 'laptimeCurve'
  | 'remainingLifeLaps' | 'remainingLifeP10' | 'remainingLifeP90' | 'lifeCappedAtFlag'
>

/** Laps from the current lap to the cliff estimate (0 or less = at or past it); null when there is no estimate. */
export function lapsToCliff(result: Pick<SimulatorResult, 'cliffOnsetLap' | 'currentLap' | 'laptimeCurve'>): number | null {
  if (!result.laptimeCurve.length || result.cliffOnsetLap <= 0) return null
  return Math.round(result.cliffOnsetLap - result.currentLap)
}

export function lifeSentence(result: ReadoutInput, status: ModelStatus): string {
  if (status === 'loading') return 'The second prediction model, which estimates the laps left, is still loading.'
  if (status === 'offline') return 'The second prediction model, which estimates the laps left, is not available right now.'
  const mid = Math.round(result.remainingLifeLaps)
  const lo = Math.round(result.remainingLifeP10)
  const hi = Math.round(result.remainingLifeP90)
  const range = lo === hi ? '' : ` (likely range ${lo} to ${hi})`
  return result.lifeCappedAtFlag
    ? `A second prediction model expects this stint to reach the chequered flag, ${plural(mid, 'lap')} after lap ${result.currentLap}${range}.`
    : `A second prediction model puts the laps left in this stint after lap ${result.currentLap} at about ${mid}${range}.`
}

export function simulatorTakeaway(result: ReadoutInput, status: ModelStatus): SimulatorTakeaway {
  if (!result.laptimeCurve.length) {
    return { headline: 'Working out your stint…', detail: 'The estimate appears as soon as the past-race figures load.' }
  }
  const life = lifeSentence(result, status)
  const onset = result.cliffOnsetLap
  if (onset <= 0) return { headline: 'There is no cliff estimate for these settings.', detail: life }
  const lap = Math.round(onset)
  if (onset >= result.stintLength) {
    return {
      headline: `No cliff expected in this ${result.stintLength}-lap stint (estimate).`,
      detail: `${lap > result.stintLength ? `It would arrive around lap ${lap}.` : 'It would arrive right at the end.'} ${life}`,
    }
  }
  const toGo = Math.round(onset - result.currentLap)
  const where =
    toGo > 0
      ? `You are on lap ${result.currentLap}: about ${plural(toGo, 'lap')} before the tyre starts losing time faster.`
      : toGo === 0
        ? `You are on lap ${result.currentLap}: the cliff is about now.`
        : `You are on lap ${result.currentLap}, past that point: the tyre is losing time faster.`
  return { headline: `Cliff expected around lap ${lap} (estimate).`, detail: `${where} ${life}` }
}

export const CLIFF_ODDS_LABELS: Record<string, string> = {
  '0_to_2': 'Cliff within 2 laps',
  '3_to_5': 'Cliff 3 to 5 laps away',
  '6_plus': 'Cliff 6 or more laps away',
  none_in_stint: 'No cliff this stint',
}
