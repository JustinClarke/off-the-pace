// What the coach's advice becomes on the way to the driver: when it may beep, when a corner note may be shown, and the words.
// The advice itself comes from ../coach. No DOM in here, and nothing allocated by what runs every frame.
import type { CoachCorner, CoachNow, CoachPhase, CornerNote, Cue } from '../core/types'

/** lift: a corner that needs less throttle but no brake. quiet: nothing to say. */
export type Say = 'quiet' | 'lift' | Exclude<CoachPhase, 'flat'>

export function sayOf(now: Readonly<CoachNow> | null): Say {
  if (!now || now.phase === 'flat') return 'quiet'
  return now.phase === 'ready' && now.corner?.brakeFrom == null ? 'lift' : now.phase
}

const CUES: Partial<Record<CoachPhase, Cue>> = { ready: 'coach-ready', brake: 'coach-brake', power: 'coach-power' }
/** Advice that comes back within this many metres is the same advice wavering, not something new. */
const NEW_M = 60

/** Turns phases into sounds, each once a stop. By distance, not by corner: the coach talks of the next corner while the car is still leaving the last. */
export class CueGate {
  /** Where each was last advised, in metres driven. */
  private readonly seen = { ready: -Infinity, brake: -Infinity, power: -Infinity }

  /** `gone` = metres driven, ever growing. */
  next(now: Readonly<CoachNow>, gone: number): Cue | null {
    const p = now.phase
    if (p !== 'ready' && p !== 'brake' && p !== 'power') return null
    const { seen } = this
    const fresh = gone - seen[p] > NEW_M && (p !== 'ready' || gone - seen.brake > NEW_M)
    seen[p] = gone
    return fresh ? CUES[p]! : null
  }
  reset() { this.seen.ready = this.seen.brake = this.seen.power = -Infinity }
}

const NOTE_S = 2.6
/** A note about a corner this long gone helps nobody. */
const STALE_S = 6
/** Not started with the next braking point closer than this, seconds: gone before it is read, it would only distract. */
const ROOM_S = 2.4

/** One note at a time, only while the coach has nothing else to say, and never beside the words about a whole lap. */
export class NoteSlot {
  private waiting: CornerNote | null = null
  private since = 0
  private until = 0
  shown: CornerNote | null = null

  offer(n: CornerNote, t: number) { this.waiting = n; this.since = t }
  clear() { this.waiting = this.shown = null }
  tick(t: number, say: Say, busy: boolean, brakeInS = Infinity): CornerNote | null {
    if (this.shown && (t >= this.until || busy || say !== 'quiet')) this.shown = null
    if (!this.waiting) return this.shown
    if (t - this.since > STALE_S || busy || say === 'ready' || say === 'lift' || say === 'brake') this.waiting = null
    else if (!this.shown && say === 'quiet' && brakeInS > ROOM_S) {
      this.shown = this.waiting
      this.waiting = null
      this.until = t + NOTE_S
    }
    return this.shown
  }
}

/** Closer to the plan than this is as good as on it. */
const CLOSE_BRAKE_M = 15
const CLOSE_POWER_M = 20
const CLOSE_KMH = 5
const near = (m: number) => `${Math.max(5, Math.round(Math.abs(m) / 5) * 5)}\u00a0m`

/** Two or three words, and only what was measured. */
export function noteText(n: CornerNote): string {
  const kmh = `${Math.round(Math.abs(n.apexKmh))}\u00a0km/h`
  switch (n.kind) {
    case 'good': return n.powerM != null && Math.abs(n.powerM) <= CLOSE_POWER_M ? 'Good exit' : n.brakeM != null && Math.abs(n.brakeM) <= CLOSE_BRAKE_M ? 'Good braking' : 'Good corner'
    case 'early-brake': return n.brakeM == null ? 'Braked early' : `Braked ${near(n.brakeM)} early`
    case 'late-brake': return n.brakeM == null ? 'Braked late' : `Braked ${near(n.brakeM)} late`
    case 'slow-apex': return `${kmh} too slow`
    case 'early-power': return 'Throttle too soon'
    case 'late-power': return n.powerM == null ? 'Throttle late' : `Throttle ${near(n.powerM)} late`
    case 'wide': return 'Ran wide'
  }
}

export interface PlanCell { text: string; state: 'good' | 'off' | 'plain' | 'none' }
export interface PlanRow { label: string; brake: PlanCell; speed: PlanCell; power: PlanCell }
const NONE: PlanCell = { text: '–', state: 'none' }
const GOOD: PlanCell = { text: 'Good', state: 'good' }

/** A lap's corners against the coach's plan, in track order. Quicker than the plan, or later on the brakes, is only a fault if it cost something. */
export function planRows(notes: readonly CornerNote[]): PlanRow[] {
  const last = new Map<CoachCorner, CornerNote>()
  for (const n of notes) last.set(n.corner, n)
  return [...last.values()].sort((a, b) => a.corner.apex - b.corner.apex).map((n) => ({
    label: n.corner.label,
    brake: n.brakeM == null ? NONE : Math.abs(n.brakeM) <= CLOSE_BRAKE_M ? GOOD : { text: `${near(n.brakeM)} ${n.brakeM < 0 ? 'early' : 'late'}`, state: n.brakeM < 0 || n.kind === 'late-brake' || n.kind === 'wide' ? 'off' : 'plain' },
    speed: Math.abs(n.apexKmh) <= CLOSE_KMH ? GOOD : { text: `${n.apexKmh < 0 ? '\u2212' : '+'}${Math.round(Math.abs(n.apexKmh))}\u00a0km/h`, state: n.apexKmh < 0 ? 'off' : 'plain' },
    power: n.powerM == null ? NONE : Math.abs(n.powerM) <= CLOSE_POWER_M ? GOOD : { text: `${near(n.powerM)} ${n.powerM < 0 ? 'early' : 'late'}`, state: n.powerM > 0 ? 'off' : 'plain' },
  }))
}
