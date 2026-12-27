// When to say "that corner again?" while driving, and which corner the button goes to. Rarely, briefly, and never again once
// the player has shown they know the button. No DOM in here.
import type { PracticeCorner } from '../core/practice'
import type { CornerNote, InputSource } from '../core/types'
import { mod } from '../../replay/onboard/math'

/** A hint after a poor corner stays this long, seconds, and comes this often in one drive. */
const HINT_S = 5
const HINTS = 3

/** Did this corner cost real time? A little early or a little slow is not worth a word: the coach has already said so. */
export function poor(n: CornerNote): boolean {
  switch (n.kind) {
    case 'wide': return true
    case 'slow-apex': return n.apexKmh <= -15
    case 'early-brake': return n.brakeM != null && n.brakeM <= -40
    case 'late-power': return n.powerM != null && n.powerM >= 50
    default: return false
  }
}

/** Is this place on the stretch that is driven to practise this corner? */
export const onStretch = (c: PracticeCorner, s: number, lapLength: number) => mod(s - c.start, lapLength) <= c.length

export class Offer {
  /** What the button goes to while the offer is up; null = nothing is offered. */
  corner: PracticeCorner | null = null
  text = ''
  private until = 0
  /** The corner last driven when it was made. At the next one the button would mean something else. */
  private at: PracticeCorner | null = null
  private hints = 0
  private hinted = false
  private known = false

  /** The place that cost most on the lap just done, for as long as its panel is up. */
  most(corner: PracticeCorner, at: PracticeCorner | null, now: number, seconds: number) {
    this.put(corner, `Practise ${corner.label}`, at, now + seconds)
  }
  /** The corner just driven went badly. Once a lap at most. */
  again(corner: PracticeCorner, now: number) {
    if (this.known || this.hinted || this.corner || this.hints >= HINTS) return
    this.hinted = true
    this.hints++
    this.put(corner, `${corner.label} again`, corner, now + HINT_S)
  }
  private put(corner: PracticeCorner, text: string, at: PracticeCorner | null, until: number) {
    this.corner = corner
    this.text = text
    this.at = at
    this.until = until
  }
  newLap() { this.hinted = false }
  /** The button was pressed: no more hints. */
  pressed() { this.known = true }
  clear() { this.corner = null }
  /** Every frame while something is offered. */
  tick(now: number, at: PracticeCorner | null) {
    if (this.corner && (now >= this.until || at !== this.at)) this.corner = null
  }
}

/** The same hands, but `take` sees every "that corner again" first. When it answers true the press has been dealt with. */
export function withOffer(input: InputSource, take: () => boolean): InputSource {
  return {
    ...input,
    takeActions() {
      const a = input.takeActions()
      return a.includes('again') && take() ? a.filter((x) => x !== 'again') : a
    },
  }
}
