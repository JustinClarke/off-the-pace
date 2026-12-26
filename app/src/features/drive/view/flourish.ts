// A lap has just ended. The light on top of the walls runs away down the road in one colour, the floodlights answer as it
// passes, and for a new best the crowd's cameras go off and sparks go up behind the walls. The road itself is never touched.
import { clamp, mod, smoothstep } from '../../replay/onboard/math'
import type { TrackModel } from '../../replay/onboard/track'
import type { Verdict } from '../core/types'
import type { DuskUniforms } from './dusk'
import type { Effects } from './effects'
import type { Placed } from './plan'

/** The screen's own colours for best and faster. A slower lap gets a plain soft light: nothing went wrong. */
const LOOK: Record<Verdict, { rgb: [number, number, number]; seconds: number; power: number; tail: number; fires: number }> = {
  best: { rgb: [0.52, 0.16, 1.0], seconds: 3.6, power: 1, tail: 420, fires: 10 },
  faster: { rgb: [0.05, 0.72, 0.20], seconds: 2.4, power: 0.85, tail: 240, fires: 0 },
  slower: { rgb: [0.42, 0.50, 0.60], seconds: 1.5, power: 0.40, tail: 130, fires: 0 },
}
const RUN = 250
const FIRST = 65
const GAP = 34

export class Flourish {
  /** 0..1, how much is going on. */
  level = 0
  private t = Infinity
  private look = LOOK.slower
  private fired = 0

  constructor(private readonly u: DuskUniforms, private readonly track: TrackModel, private readonly fires: Placed[]) {}

  start(v: Verdict) {
    this.look = LOOK[v]
    this.t = 0
    this.fired = 0
  }

  stop() {
    this.t = Infinity
  }

  update(dt: number, calm: boolean, effects: Effects) {
    const { u, look } = this
    if (!calm) u.uTime.value = (u.uTime.value + dt) % 600
    else u.uTime.value = 0
    if (this.t > look.seconds) {
      this.level = 0
      u.uFlash.value.w = 0
      return
    }
    this.t += dt
    const k = clamp(this.t / look.seconds, 0, 1)
    // Calm: one slow swell of colour, everywhere at once, with nothing running or sparking.
    this.level = calm ? 0.6 * look.power * Math.sin(k * Math.PI) ** 2 : look.power * smoothstep(0, 0.03, k) * (1 - smoothstep(0.55, 1, k))
    u.uFlash.value.set(look.rgb[0], look.rgb[1], look.rgb[2], this.level)
    u.uWave.value.set(calm ? 900 : this.t * RUN, calm ? 1e6 : look.tail)
    if (calm) return
    while (this.fired < Math.min(look.fires, this.fires.length) && this.t * RUN > this.fires[this.fired].s) {
      const f = this.fires[this.fired++]
      effects.fountain(f.x, f.y, f.z)
    }
  }

  /** How much of the flourish a lamp at s shows now. */
  at(s: number): number {
    if (!(this.level > 0)) return 0
    const { x, y } = this.u.uWave.value
    const ahead = s > this.track.length - 60 ? mod(s, this.track.length) - this.track.length : s
    const behind = x - ahead
    return ahead > 1200 || behind < 0 ? 0 : this.level * smoothstep(0, 14, behind) * Math.exp(-behind / y)
  }
}

export const FIRE_AT = Array.from({ length: 10 }, (_, i) => ({ s: FIRST + Math.floor(i / 2) * GAP, side: i % 2 ? 1 : -1 }))
