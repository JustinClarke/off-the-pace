// The fan-facing race-gap answer that system.md asks for, as a function. The scripted stubs (eval stub and
// CLI demo) build their teammate_race answers with it, so the wording they exercise against the checker is
// the wording a model is told to use. It reads only the card's model projection.
//
//   "On 59 comparable clean laps, Verstappen was 0.62 seconds per lap quicker than Pérez [card ...].
//    Traffic can affect this comparison, so treat it as an estimate, not a pure driver-skill score."
//
// "after the tyre adjustment" appears only when the card says the gap is tyre-adjusted (adj: true;
// policy GAP_NOT_TYRE_ADJUSTED). close / uncertain evidence never names a faster driver.

export interface RaceGapProjection {
  id: string
  v: number | string | boolean | null
  n: string
  cav: string[]
  ev?: string
  adj?: boolean
  vs?: string
  why?: string
}

/** The TRAFFIC_IN_GAP sentence, verbatim from system.md. */
export const TRAFFIC_SENTENCE = 'Traffic can affect this comparison, so treat it as an estimate, not a pure driver-skill score.'

const lapsOf = (p: RaceGapProjection) => Number(/^\d+/.exec(p.n)?.[0] ?? 0)
const secs = (x: number) => Math.abs(x).toFixed(2)

export function raceGapAnswer(p: RaceGapProjection, who: string, mate?: string): string {
  const rival = mate ?? p.vs ?? 'their teammate'
  const cite = `[card ${p.id}]`
  if (typeof p.v !== 'number') {
    return `There is no reliable gap for ${who} against ${rival} here: no value ${cite}. The card says: ${p.why ?? 'unavailable'}.`
  }
  const v = p.v
  const n = lapsOf(p)
  const adj = p.adj === true ? ' after the tyre adjustment' : ''
  let lead: string
  if (p.ev === 'close') {
    lead = `On ${n} comparable clean laps, ${who} and ${rival} were too close to call: the gap was ${secs(v)} seconds per lap${adj} ${cite}.`
  } else if (p.ev === 'uncertain') {
    lead = `On ${n} comparable clean laps, the gap was ${secs(v)} seconds per lap in ${v < 0 ? who : rival}'s favour${adj} ${cite}, but the data can't say who was faster.`
  } else {
    lead = `On ${n} comparable clean laps, ${who} was ${secs(v)} seconds per lap ${v < 0 ? 'quicker' : 'slower'} than ${rival}${adj} ${cite}.`
  }
  const out = [lead]
  if (n < 12) out.push('It rests on few paired laps, so read it as directional.')
  // Always: true for every export (traffic is never removed from the paired laps), and older cards lack the caveat code.
  out.push(TRAFFIC_SENTENCE)
  if (p.cav.includes('TRAFFIC_IMBALANCE_SENSITIVE')) out.push('In this race the comparison is also sensitive to measured traffic imbalance, so take extra care with it.')
  if (p.cav.includes('TRAFFIC_UNMEASURED')) out.push('Traffic could not be measured on most of these laps.')
  return out.join(' ')
}
