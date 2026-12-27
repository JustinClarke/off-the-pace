// The HUD. React draws it once; after that HudWriter changes only the text and bars that have changed, straight in the page.
import { forwardRef, type ReactNode } from 'react'
import { fmtGap, fmtLapTime } from '../../replay/core/format'
import type { LapResult } from '../core/lap'
import type { Attempt, PracticeCorner } from '../core/practice'
import { SPEC } from '../physics'
import { CoachPanel } from './CoachHud'
import type { MiniMap } from './map'
import { PUT_BACK_S, type HudFrame } from './session'
import { attemptWords, tryTime, type Moment } from './words'

const LIGHTS = 12
const LIGHTS_FROM = 9000
/** Text on the screen changes this often: faster cannot be read. */
const TEXT_S = 0.1

/** How long the first lap's words stay up after the line. */
const FIRST_WORDS_S = 5

/** 81.23 -> "1:21.2": a running clock needs no more, and tenths can be read. */
export function clock(s: number): string {
  const t = Math.floor(s * 10 + 1e-6)
  const m = Math.floor(t / 600)
  const r = t - m * 600
  return `${m}:${String(Math.floor(r / 10)).padStart(2, '0')}.${r % 10}`
}

export function deltaText(d: number): string {
  if (!Number.isFinite(d)) return '–.––'
  const c = Math.round(d * 100) / 100
  return fmtGap(c === 0 ? 0 : Math.max(-99.99, Math.min(99.99, c)), 2)
}

/** A running attempt: under a minute there is no minute to show, which also tells it from a lap at a glance. */
const tryClock = (s: number) => (s < 60 ? `${Math.floor(s)}.${Math.floor((s % 1) * 10 + 1e-6)}` : clock(s))

/** The names of the buttons on the device in use. */
export interface HudKeys { again: string; restart: string; pause: string }

interface Props {
  map: MiniMap
  /** On the tag over the car being chased. */
  tag: string
  notes: string[]; aids: string; sectors: boolean; moment: ReactNode; keys: HudKeys
  /** The corner being practised, and its stretch on the map. */
  practice: PracticeCorner | null; stretch: string | null
  children?: ReactNode
}

export const Hud = forwardRef<HTMLDivElement, Props>(function Hud({ map, tag, notes, aids, sectors, moment, keys, practice, stretch, children }, ref) {
  // The writer finds its places once, so everything it moves is always here; what does not belong to the moment is hidden by CSS.
  return (
    <div className="dr-hud" data-practice={practice ? 'yes' : undefined} ref={ref}>
      <section className="dr-times" aria-label={practice ? 'This attempt' : 'Lap times'}>
        {practice && <p className="dr-practice"><span className="rp-label">Practice</span><b className="rp-display">{practice.label}</b></p>}
        <div className="dr-clock rp-display" data-h="clock"></div>
        <dl className="dr-lap-only">
          <div><dt>Last</dt><dd data-h="last">–:––.–––</dd></div>
          <div><dt>Best</dt><dd data-h="best">–:––.–––</dd></div>
        </dl>
        <dl className="dr-try-only"><div><dt>Your best</dt><dd data-h="tryBest" /></div></dl>
        {sectors && (
          <ol className="dr-sectors dr-lap-only">
            {[0, 1, 2].map((i) => <li key={i} data-h={`sec${i}`}><span>S{i + 1}</span><b>––.–</b><em /></li>)}
          </ol>
        )}
        <p className="dr-uncounted" data-h="void" hidden role="status">{practice ? 'Will not count' : 'This lap will not count'}</p>
        {children}
        <p className="dr-again" data-h="again" hidden><kbd>{keys.again}</kbd><span data-h="againText" /></p>
      </section>

      <section className="dr-delta" data-h="delta" aria-label={practice ? 'Gap to your best attempt' : 'Gap at this point of the lap'}>
        <div className="dr-delta-n rp-display" data-h="deltaN"></div>
        <div className="dr-delta-bar"><i data-h="deltaBar" /></div>
        <div className="rp-label" data-h="deltaL">Lap starts at the line</div>
      </section>
      {moment}
      <div className="dr-attempt" data-h="try" hidden role="status" style={{ '--back': `${PUT_BACK_S}s` } as React.CSSProperties}>
        <p className="rp-display" data-h="tryHead" /><b className="rp-display" data-h="tryTime" /><i />
      </div>
      <CoachPanel />
      <p className="dr-note" data-h="note" hidden role="status">Wrong way</p>

      <section className="dr-map" aria-label="Track map">
        <svg viewBox={`0 0 ${map.w} ${map.h}`} aria-hidden="true">
          <path className="dr-map-road" d={map.path} />
          <path className="dr-map-line" d={map.line} />
          {stretch && <path className="dr-map-stretch" d={stretch} />}
        </svg>
        <i className="dr-dot dr-dot-rival" data-h="dotR" hidden />
        <i className="dr-dot dr-dot-me" data-h="dotM" />
      </section>

      <section className="dr-dash" aria-label="Car">
        <div className="dr-lights" data-h="lights">{Array.from({ length: LIGHTS }, (_, i) => <i key={i} />)}</div>
        <div className="dr-gear rp-display" data-h="gear">1</div>
        <div className="dr-speed"><b className="rp-display" data-h="speed"></b><span className="rp-label">km/h</span></div>
        <div className="dr-pedals">
          <span className="dr-pedal dr-brk"><i data-h="brk" /></span>
          <span className="dr-pedal dr-thr"><i data-h="thr" /></span>
        </div>
        <div className="dr-drs" data-h="drs" data-state="shut">DRS</div>
      </section>

      <div className="dr-tag" data-h="tag" hidden><b>{tag}</b><span data-h="tagM" /></div>

      <footer className="dr-foot">
        <span>{aids}</span>
        {notes.map((n) => <span key={n}>{n}</span>)}
        {practice && <span><kbd>{keys.restart}</kbd> Try again <kbd>{keys.pause}</kbd> Full laps</span>}
      </footer>
    </div>
  )
})

/** A lap's own moment, in the place of the gap, which has nothing to say in the first seconds of a lap. */
export function MomentCard({ m, children }: { m: Moment; /** What it earned, or what to aim for next. */ children?: ReactNode }) {
  return (
    <div className="dr-moment" data-kind={m.kind} role="status">
      <p className="rp-display">{m.head}</p>
      <b className="rp-display">{m.time}</b>
      <span>{m.foot}</span>
      {children}
    </div>
  )
}

const INTS = Array.from({ length: 500 }, (_, i) => String(i))

export class HudWriter {
  private readonly el: Record<string, HTMLElement> = {}
  private readonly lamps: HTMLElement[]
  private readonly shown: Record<string, string | number> = {}
  private readonly mapScale: () => number
  private wait = 0
  private lit = -1
  private quietUntil = 0
  private clockS = 0
  private tagAt = 0
  private chased: string | null = null
  /** In practice: the time to beat at this corner, or null. */
  private toBeat: number | null = null

  constructor(root: HTMLElement, private readonly map: MiniMap) {
    root.querySelectorAll<HTMLElement>('[data-h]').forEach((e) => { this.el[e.dataset.h!] = e })
    this.lamps = [...this.el.lights.children] as HTMLElement[]
    const box = root.querySelector<HTMLElement>('.dr-map')!
    let k = box.clientWidth / map.w
    addEventListener('resize', this.measure = () => { k = box.clientWidth / map.w })
    this.mapScale = () => k
  }
  private readonly measure: () => void
  dispose() { removeEventListener('resize', this.measure) }

  private text(key: string, v: string) {
    if (this.shown[key] === v) return
    this.shown[key] = v
    this.el[key].textContent = v
  }
  /** The display face has digits of different widths: each character gets its own cell, so a running number stands still. */
  private digits(key: string, v: string) {
    if (this.shown[key] === v) return
    this.shown[key] = v
    const e = this.el[key]
    while (e.children.length > v.length) e.lastElementChild!.remove()
    while (e.children.length < v.length) e.append(document.createElement('i'))
    for (let i = 0; i < v.length; i++) {
      const c = e.children[i] as HTMLElement
      if (c.textContent === v[i]) continue
      c.textContent = v[i]
      c.className = v[i] === '.' || v[i] === ':' ? 'dr-thin' : ''
    }
  }
  private bar(key: string, v: number) {
    const q = Math.round(v * 50)
    if (this.shown[key] === q) return
    this.shown[key] = q
    this.el[key].style.transform = `scaleY(${q / 50})`
  }
  private show(key: string, on: boolean) {
    const id = `${key}:on`
    if (this.shown[id] === Number(on)) return
    this.shown[id] = Number(on)
    this.el[key].hidden = !on
  }
  private state(key: string, v: string) {
    const id = `${key}:state`
    if (this.shown[id] === v) return
    this.shown[id] = v
    this.el[key].dataset.state = v
  }

  draw(f: HudFrame, now: number) {
    const c = f.car
    this.dot('dotM', c.x, c.z)
    if (this.shown.ghost !== Number(f.ghostShown)) {
      this.shown.ghost = Number(f.ghostShown)
      this.el.dotR.hidden = !f.ghostShown
    }
    if (f.ghostShown) this.dot('dotR', f.ghostX, f.ghostZ)
    this.bar('thr', c.throttle)
    this.bar('brk', c.brake)
    const lit = Math.max(0, Math.min(LIGHTS, Math.round(((c.rpm - LIGHTS_FROM) / (SPEC.shiftUpAt - LIGHTS_FROM)) * LIGHTS)))
    if (lit !== this.lit) {
      for (let i = 0; i < LIGHTS; i++) this.lamps[i].className = i < lit ? 'on' : ''
      this.lit = lit
      this.state('lights', c.rpm > SPEC.shiftUpAt + 150 ? 'over' : '')
    }
    this.text('gear', c.gear < 0 ? 'R' : c.gear === 0 ? 'N' : INTS[c.gear])
    this.state('drs', c.drsOpen > 0.5 ? 'open' : c.drsAllowed ? 'ready' : 'shut')

    // Text at a rate the eye can follow.
    this.clockS = now / 1000
    if (this.clockS < this.wait) return
    this.wait = this.clockS + TEXT_S
    this.digits('speed', INTS[Math.min(499, Math.round(Math.hypot(c.v, c.vLat) * 3.6))])
    if (this.clockS > this.quietUntil) this.digits('clock', !f.practice ? clock(f.lapTime) : f.over ? tryTime(f.lapTime) : tryClock(f.lapTime))
    this.state('clock', f.valid ? '' : 'void')
    // At the very start of an attempt there is no gap yet, and none is what it is.
    const delta = f.practice && this.toBeat != null && !Number.isFinite(f.delta) ? 0 : f.delta
    const known = Number.isFinite(delta)
    if (known) this.digits('deltaN', deltaText(delta))
    this.state('delta', !known ? (!f.practice && (this.chased || !f.running || f.lapTime < FIRST_WORDS_S) ? 'wait' : 'none') : delta < -0.005 ? 'ahead' : delta > 0.005 ? 'behind' : 'level')
    this.text('deltaL', f.practice ? 'to your best' : known ? this.chased! : this.chased ? 'Lap starts at the line' : 'Your first counted lap is the one to beat')
    const w = known ? Math.max(-1, Math.min(1, delta / 2)) : 0
    const q = Math.round(w * 100) / 100
    if (this.shown.deltaBar !== q) {
      this.shown.deltaBar = q
      this.el.deltaBar.style.transform = `scaleX(${-q})`
    }
    this.show('note', f.wrongWay)
    // The result of an attempt says it already.
    this.show('void', f.running && !f.valid && !f.over)
  }

  private dot(key: string, x: number, z: number) {
    const k = this.mapScale()
    this.el[key].style.transform = `translate(${(this.map.px(x, z) * k).toFixed(1)}px,${(this.map.py(x, z) * k).toFixed(1)}px)`
  }

  /** Who the gap is to, as in "to your best"; null when there is nothing to chase yet. */
  chasing(label: string | null) {
    this.chased = label
    this.wait = 0
  }

  /** The car is at the start of an attempt, with this time to beat. */
  attemptStart(bestS: number | null) {
    this.toBeat = bestS
    this.text('tryBest', bestS == null ? 'No time' : tryTime(bestS))
    this.show('try', false)
    this.wait = 0
  }
  /** What it came to, in the place of the gap, until the car is put back. */
  attempt(a: Attempt) {
    const w = attemptWords(a)
    this.text('tryHead', w.head)
    this.text('tryTime', w.time)
    this.el.try.dataset.kind = w.kind
    this.show('try', true)
    if (a.best) this.text('tryBest', w.time)
    this.wait = 0
  }
  /** What the "that corner again" button would do now; null = nothing worth saying. */
  offer(text: string | null) {
    if (text != null) this.text('againText', text)
    this.show('again', text != null)
  }

  /** The rival's name over their car, once they are far enough away for it not to cover the road. */
  tag(g: { x: number; y: number; visible: boolean; distance: number }) {
    const show = g.visible && g.distance > 12
    if (this.shown.tag !== Number(show)) {
      this.shown.tag = Number(show)
      this.el.tag.hidden = !show
    }
    if (!show) return
    this.el.tag.style.transform = `translate(${Math.round(g.x)}px,${Math.round(g.y)}px)`
    if (this.clockS >= this.tagAt) {
      this.tagAt = this.clockS + 0.25
      this.text('tagM', `${INTS[Math.min(499, Math.round(g.distance))]} m`)
    }
  }

  sector(i: number, timeS: number, diffS: number, own: boolean) {
    const e = this.el[`sec${i}`]
    if (!e) return
    e.children[1].textContent = timeS.toFixed(3)
    e.children[2].textContent = Number.isFinite(diffS) ? fmtGap(diffS, 2) : ''
    e.dataset.state = own ? 'best' : diffS < 0 ? 'ahead' : diffS > 0 ? 'behind' : 'level'
    e.dataset.fresh = 'true'
  }

  /** The exact time stays on the clock for a moment, as on a timing screen. */
  lap(r: LapResult) {
    this.digits('clock', fmtLapTime(r.timeS))
    this.quietUntil = this.clockS + 2.5
    this.text('last', fmtLapTime(r.timeS))
    this.state('last', r.valid ? '' : 'void')
  }
  best(s: number | null) { this.text('best', s == null ? '–:––.–––' : fmtLapTime(s)) }

  /** Sector results stay up until the first sector of the next lap, then make room. */
  clearSectors(from = 0) {
    for (let i = from; i < 3; i++) {
      const e = this.el[`sec${i}`]
      if (!e) return
      e.children[1].textContent = '––.–'
      e.children[2].textContent = ''
      delete e.dataset.state
      delete e.dataset.fresh
    }
  }
  /** From laps to practice or back: nothing of the one stays up in the other. */
  restart() {
    this.clearSectors()
    this.show('try', false)
    this.quietUntil = 0
    this.wait = 0
  }
}
