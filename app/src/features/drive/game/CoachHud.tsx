// The coach on the screen: brake gauge on the left, throttle on the right, as the pedals are, each with a mark to fill to.
// Between them one word, and at full level the speed, the gear and the way the corner goes. Drawn once; the writer moves it.
import type { CoachLevel, CoachNow, CornerNote } from '../core/types'
import { NoteSlot, noteText, sayOf, type Say } from './coaching'

export function CoachPanel() {
  return (
    <section className="dr-coach" data-c="root" data-say="quiet" data-tone="quiet" data-level="off" aria-hidden="true">
      <div className="dr-coach-close"><i data-c="closeL" /><i data-c="closeR" /></div>
      <div className="dr-gauge dr-gauge-brk" data-c="brk"><span><s data-c="brkOver" /><i data-c="brkFill" /></span><u data-c="brkMark" /></div>
      <div className="dr-coach-mid">
        <b className="rp-display" data-c="word" />
        <div className="dr-coach-facts">
          <svg viewBox="0 0 40 32" data-c="side" data-side="right"><path d="M4 30V17Q4 9 12 9H25V1L39 13 25 25V17H13V30Z" /></svg>
          <span className="rp-display" data-c="speed" /><small>km/h</small>
          <em className="rp-display" data-c="gear" />
        </div>
      </div>
      <div className="dr-gauge dr-gauge-thr" data-c="thr"><span><s data-c="thrOver" /><i data-c="thrFill" /></span><u data-c="thrMark" /></div>
      <p className="dr-coach-note" data-c="note" data-kind="off"><small data-c="noteAt" /><b data-c="noteText" /></p>
    </section>
  )
}

const WORD: Record<Say, string> = { quiet: '', ready: 'Ready', lift: 'Lift', brake: 'Brake', ease: 'Ease off', turn: 'Turn', power: 'Power' }
/** Own pedal this close to the one wanted is a match. */
const MATCH = 0.12
/** The countdown runs for as long as the warning does, within reason. */
const SPAN = { min: 0.6, max: 3 }
/** Between two clear words the advice can pass through 'turn' or nothing for an instant. That is not worth a flicker. */
const SETTLE_S = 0.12
/** The advice takes this long to reach its full height: until then the mark stays where it was announced. */
const FIRST_S = 0.25
const SPEEDS = Array.from({ length: 80 }, (_, i) => String(i * 5))
const GEARS = Array.from({ length: 9 }, (_, i) => `G${i}`)

export class CoachWriter {
  private readonly el: Record<string, HTMLElement> = {}
  private readonly shown: Record<string, string | number> = {}
  private readonly slot = new NoteSlot()
  private say: Say = 'quiet'
  private next: Say = 'quiet'
  private nextAt = 0
  private saidAt = 0
  private span = 1
  private level: CoachLevel = 'off'
  private busyUntil = 0
  private t = 0
  private note: CornerNote | null = null

  constructor(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('[data-c]').forEach((e) => { this.el[e.dataset.c!] = e })
  }
  setLevel(l: CoachLevel) {
    this.level = l
    this.data('root', 'level', l)
    if (l !== 'full') this.slot.clear()
  }
  /** The car was moved, or the menu is open. */
  clear() { this.slot.clear() }
  /** The words about a whole lap are up for this long. */
  busy(seconds: number) { this.busyUntil = this.t + seconds }
  offer(n: CornerNote) { if (this.level === 'full') this.slot.offer(n, this.t) }

  private data(key: string, name: string, v: string) {
    const id = key + name
    if (this.shown[id] === v) return
    this.shown[id] = v
    this.el[key].dataset[name] = v
  }
  private text(key: string, v: string) {
    if (this.shown[key] === v) return
    this.shown[key] = v
    this.el[key].textContent = v
  }
  private close(key: string, v: number) {
    const q = Math.round(Math.max(0, Math.min(1, v)) * 80)
    if (this.shown[key] === q) return
    this.shown[key] = q
    this.el[key].style.transform = `scaleX(${q / 80})`
  }
  /** Everything in a gauge is as tall as the gauge and slides: its top edge is the pedal. */
  private slide(key: string, v: number) {
    const q = Math.round(Math.max(0, Math.min(1, v)) * 60)
    if (this.shown[key] === q) return
    this.shown[key] = q
    this.el[key].style.transform = `translateY(${((1 - q / 60) * 100).toFixed(1)}%)`
  }
  /** Solid up to what is wanted, striped past it. */
  private gauge(key: 'brk' | 'thr', own: number, want: number, on: boolean) {
    const brk = key === 'brk'
    this.slide(brk ? 'brkFill' : 'thrFill', on ? Math.min(own, want) : own)
    this.slide(brk ? 'brkOver' : 'thrOver', own)
    this.slide(brk ? 'brkMark' : 'thrMark', want)
    this.data(key, 'on', on ? 'yes' : 'no')
    this.data(key, 'match', on && want > 0.05 && Math.abs(own - want) <= MATCH ? 'yes' : 'no')
  }

  /** brake and throttle are the player's own pedals. */
  draw(now: Readonly<CoachNow> | null, brake: number, throttle: number, t: number) {
    this.t = t
    let say = this.level === 'off' ? 'quiet' : sayOf(now)
    if (say !== this.next) { this.next = say; this.nextAt = t }
    if (now && this.say !== 'quiet' && (say === 'turn' || say === 'quiet') && t - this.nextAt < SETTLE_S) say = this.say
    if (say !== this.say) {
      if (say === 'ready') this.span = Math.max(SPAN.min, Math.min(SPAN.max, now!.brakeInS))
      this.say = say
      this.saidAt = t
      this.data('root', 'say', say)
      // The last words stay as they were while the panel fades.
      if (say !== 'quiet') {
        this.text('word', WORD[say])
        this.data('root', 'tone', say)
      }
    }
    const n = this.slot.tick(t, say, t < this.busyUntil, now ? now.brakeInS : Infinity)
    if (n !== this.note) {
      this.note = n
      if (n) {
        this.text('noteAt', n.corner.label)
        this.text('noteText', noteText(n))
        this.data('note', 'kind', n.kind === 'good' ? 'good' : 'off')
      }
      this.data('root', 'note', n ? 'yes' : 'no')
    }
    if (say === 'quiet' || !now) return
    if (say === 'ready' || say === 'lift' || say === 'brake') {
      const k = say === 'ready' ? 1 - now.brakeInS / this.span : 1
      this.close('closeL', k)
      this.close('closeR', k)
    }
    if (this.level !== 'full') return
    const c = now.corner
    // Before the braking point the mark already stands where the pedal will be wanted.
    const first = say === 'ready' || (say === 'brake' && t - this.saidAt < FIRST_S)
    this.gauge('brk', brake, first && c ? Math.max(c.brakePeak, now.brake) : now.brake, say === 'ready' || say === 'brake' || say === 'ease')
    this.gauge('thr', throttle, now.throttle, say === 'power' || say === 'lift' || say === 'turn')
    if (!c) return
    this.text('speed', SPEEDS[Math.max(0, Math.min(79, Math.round((now.target * 3.6) / 5)))])
    this.text('gear', GEARS[Math.max(1, Math.min(8, c.gear))])
    this.data('side', 'side', c.side)
  }
}
