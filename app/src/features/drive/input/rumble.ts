// Dual rumble that cannot run away: short overlapping effects, at most about 16 a second, at most two waiting, nothing thrown.
interface Actuator {
  type?: string
  effects?: readonly string[]
  playEffect?: (type: string, params: object) => Promise<unknown>
  reset?: () => Promise<unknown>
}

const GAP = 60
const LENGTH = 140
/** A promise that never settles must not silence the pad for good. */
const FORGET = 800

export class Rumble {
  private act: Actuator | null = null
  private strong = 0
  private weak = 0
  private sentStrong = 0
  private sentWeak = 0
  private sentAt = -1e9
  private waiting = 0
  private batch = 0
  private readonly params = { startDelay: 0, duration: LENGTH, strongMagnitude: 0, weakMagnitude: 0 }

  private key = -1

  /** Every frame, with the pad's slot. Chrome hands out a different actuator object from one reading to the next, so the slot decides
      whether this is a new pad. */
  attach(key: number, gp: Gamepad | null) {
    const a = ((gp as unknown as { vibrationActuator?: Actuator } | null)?.vibrationActuator) ?? null
    const ok = a && typeof a.playEffect === 'function' && (!a.effects || a.effects.includes('dual-rumble'))
    const next = ok ? a : null
    if (key === this.key) { this.act = next; return }
    this.stop()
    this.key = key
    this.act = next
    this.waiting = 0
    this.batch++
  }

  get available() { return this.act !== null }

  /** Safe to call every frame. Peaks between two sends are kept, so a one-frame knock is still felt. */
  set(strong: number, weak: number, now: number) {
    if (!this.act) return
    const s = level(strong), w = level(weak)
    if (s === 0 && w === 0 && this.strong === 0 && this.weak === 0) { this.stop(); return }
    this.strong = Math.max(this.strong, s)
    this.weak = Math.max(this.weak, w)
    if (now - this.sentAt < GAP) return
    if (this.waiting >= 2) {
      if (now - this.sentAt < FORGET) return
      this.waiting = 0
      this.batch++
    }
    this.params.strongMagnitude = this.sentStrong = this.strong
    this.params.weakMagnitude = this.sentWeak = this.weak
    this.strong = this.weak = 0
    this.sentAt = now
    this.waiting++
    const batch = this.batch
    const done = () => { if (batch === this.batch && this.waiting > 0) this.waiting-- }
    try {
      const p = this.act.playEffect!('dual-rumble', this.params)
      if (p && typeof p.then === 'function') p.then(done, done)
      else done()
    } catch { done() }
  }

  stop() {
    this.strong = this.weak = 0
    if (!this.act || (this.sentStrong === 0 && this.sentWeak === 0)) return
    this.sentStrong = this.sentWeak = 0
    this.sentAt = -1e9
    try {
      const p = this.act.reset?.()
      if (p && typeof p.then === 'function') p.then(noop, noop)
    } catch { /* the effect is short: it ends by itself */ }
  }
}

const noop = () => {}
const level = (v: number) => (v > 0.01 ? Math.min(1, v) : 0)
