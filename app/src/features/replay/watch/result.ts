// What may be said about a driver who has taken the flag. The road and the result differ when a penalty or a disqualification comes later.
import type { Engine } from '../core/engine'
import { ordinal } from '../core/format'
import type { OrderRow } from '../core/types'

export interface FlagWords {
  /** Follows the name: "Smith wins". */
  verb: string
  /** On its own: "1st". */
  place: string
  /** Where the car crossed the line, when the result says otherwise. */
  note: string | null
}

export function flagWords(engine: Engine, me: OrderRow, official: boolean): FlagWords {
  const d = engine.race.drivers.find((x) => x.code === me.code)!
  const road = official ? engine.order(engine.officialT).find((r) => r.code === me.code)!.pos : me.pos
  if (!official) {
    // The same words for everyone, or their absence would hint at a penalty to come.
    return { verb: `crosses the line ${ordinal(me.pos)}`, place: ordinal(me.pos), note: null }
  }
  const note = road === me.pos ? null : `Crossed the line ${ordinal(road)}`
  if (d.status === 'Disqualified') return { verb: 'disqualified', place: 'Disqualified', note }
  return { verb: me.pos === 1 ? 'wins' : ordinal(me.pos), place: ordinal(me.pos), note }
}
