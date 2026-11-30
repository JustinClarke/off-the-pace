// Fan headline for the lap split page: which part of the model's split cost the most on an average lap.
// Sign convention (transform.ts, int_lap_residual_decomposed): seconds a lap, positive = slower. Track noise is a
// diagnostic outside the sum, so it never leads. Pure; see fanTakeaway.test.ts.
import { fmtSeconds, isNum, joinNames, pickLeader, plural } from '../../ui/fan'
import type { ComponentBar, WaterfallResult } from './transform'

/** Engineer bar label (transform.ts) -> the plain name Fan view shows. */
export const PLAIN_LABEL: Record<string, string> = {
  Fuel: 'Fuel',
  Compound: 'Tyres',
  Constructor: 'Car',
  'Dirty Air': 'Dirty air',
  'Driver Skill': 'Driver',
  'Track noise': 'Track noise',
}

/** How each part reads as the subject of a sentence. */
const SUBJECT: Record<string, string> = {
  Fuel: 'fuel load',
  Compound: 'the tyres',
  Constructor: 'the car',
  'Dirty Air': 'dirty air',
  'Driver Skill': 'the driver part',
}

/** Values closer than this read the same at two decimals (seconds a lap). */
export const TIE_S = 0.005

export function plainBars(bars: ComponentBar[]): ComponentBar[] {
  return bars.map((b) => ({ ...b, label: PLAIN_LABEL[b.label] ?? b.label }))
}

/**
 * The shared chart prints one engineer line per partly measured bar. Fan view drops those notes and says the same
 * thing in one sentence per coverage figure. Bars with no measurement at all keep their "unavailable" line.
 */
export function chartBars(bars: ComponentBar[]): { bars: ComponentBar[]; coverage: string[] } {
  const groups = new Map<string, string[]>()
  const out = plainBars(bars).map((b) => {
    if (!b.note || b.unavailable) return b
    groups.set(b.note, [...(groups.get(b.note) ?? []), b.label])
    return { ...b, note: undefined }
  })
  const coverage = [...groups].map(([note, labels]) => `Not measured on every lap. ${joinNames(labels)}: ${note}.`)
  return { bars: out, coverage }
}

export interface WaterfallTakeaway {
  headline: string
  detail: string
  thin: boolean
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function waterfallTakeaway(result: WaterfallResult | undefined, name: string, where: string): WaterfallTakeaway {
  const parts = (result?.bars ?? []).filter((b) => b.label in SUBJECT)
  const out = pickLeader(parts, (b) => b.value, { better: 'higher', tieWithin: TIE_S })
  if (!result || out.kind === 'empty') {
    return {
      headline: 'There are no measured laps to split here.',
      detail: 'Try another race or another driver.',
      thin: false,
    }
  }

  const missing = parts.filter((b) => !isNum(b.value)).map((b) => SUBJECT[b.label])
  const thin = result.nClosedLaps === 0
  const context = [
    `${where}, averaged over ${plural(result.nLaps, 'counted lap')}.`,
    thin ? 'No lap has all five parts measured, so the parts may not add up.' : '',
    missing.length ? `There is no figure for ${joinNames(missing)} here.` : '',
  ]
  const detail = (extra = '') => [...context, extra].filter(Boolean).join(' ')

  const top = out.kind === 'clear' || out.kind === 'single' ? out.leader : out.kind === 'tie' ? out.tied[0] : out.best
  if ((top.value as number) <= TIE_S) {
    const best = pickLeader(parts, (b) => b.value, { better: 'lower' })
    const low = best.kind === 'clear' || best.kind === 'single' ? best.leader : best.kind === 'tie' ? best.tied[0] : top
    const gain = low.value as number
    return {
      headline: gain < -TIE_S
        ? `No part cost ${name} time on an average lap. The biggest saving came from ${SUBJECT[low.label]}: about ${fmtSeconds(gain)}, in the model's split.`
        : `On an average lap, every measured part rounds to zero for ${name}, in the model's split.`,
      detail: detail(),
      thin,
    }
  }

  const shared = 'Every car pays a fuel and tyre cost, so a large figure there is normal.'
  if (out.kind === 'tie') {
    const names = out.tied.map((b) => SUBJECT[b.label])
    return {
      headline: `${cap(joinNames(names))} cost ${name} about the same on an average lap: about ${fmtSeconds(top.value as number)} each, in the model's split.`,
      detail: detail(out.tied.some((b) => b.label === 'Fuel' || b.label === 'Compound') ? shared : ''),
      thin,
    }
  }
  return {
    headline: `${cap(SUBJECT[top.label])} cost ${name} the most on an average lap: about ${fmtSeconds(top.value as number)}, in the model's split.`,
    detail: detail(top.label === 'Fuel' || top.label === 'Compound' ? shared : ''),
    thin,
  }
}
