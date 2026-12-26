// Things that open over the player: a dialog shell, sync, help and the first-visit hints.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { StartWords } from '../core/start'
import type { RaceData } from '../core/types'
import { Icon } from './icons'
import type { SyncState } from './sync'

export function Panel({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current() }
    }
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('keydown', key, true); before?.focus?.() }
  }, [])
  return (
    <div className={`rp-dialog ${className}`} role="dialog" aria-label={title} tabIndex={-1} ref={ref}>
      <header>
        <h2 className="rp-display">{title}</h2>
        <button type="button" className="rp-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
      </header>
      {children}
    </div>
  )
}

interface SyncProps {
  state: SyncState
  start: StartWords
  driverName: string
  afterRed: boolean
  onLights: () => void
  onLine: () => void
  onNudge: (d: number) => void
  onBack: () => void
  onStop: () => void
  onClose: () => void
}
const NUDGES = [30, 5, 0.5]

export function SyncPanel({ state, start, driverName, afterRed, onLights, onLine, onNudge, onBack, onStop, onClose }: SyncProps) {
  const [moved, setMoved] = useState(0)
  const nudge = (d: number) => { setMoved((m) => Math.round((m + d) * 10) / 10); onNudge(d) }
  return (
    <Panel title="Match your video" onClose={onClose} className="rp-syncpanel">
      <p>{afterRed && state !== 'off'
        ? 'The race was stopped and restarted. Some recordings cut the wait, so match it again.'
        : 'Play the race on your other screen. Press the button at the moment shown, and the replay keeps step with it.'}</p>
      <button type="button" className="rp-btn rp-solid rp-lights" onClick={() => { setMoved(0); onLights() }}>
        {start.kind === 'lights' && <span className="rp-lamps" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
        Press when {start.cue}
      </button>
      <button type="button" className="rp-btn rp-line rp-line-btn" onClick={() => { setMoved(0); onLine() }}>
        Already racing? Press when {driverName} crosses the line
      </button>
      <p className="rp-fine">The second button uses the lap nearest to where the replay is now. Move the replay to about the right lap first.</p>
      {state !== 'off' && (
        <div className="rp-nudge">
          <span className="rp-label">Fine-tune</span>
          <div className="rp-nudge-row">
            <span>Replay is ahead</span>
            {NUDGES.map((d) => <button type="button" key={d} className="rp-btn rp-line rp-mono" onClick={() => nudge(-d)} aria-label={`Move the replay back ${d} seconds`}>−{d}</button>)}
          </div>
          <div className="rp-nudge-row">
            <span>Replay is behind</span>
            {NUDGES.map((d) => <button type="button" key={d} className="rp-btn rp-line rp-mono" onClick={() => nudge(d)} aria-label={`Move the replay forward ${d} seconds`}>+{d}</button>)}
          </div>
          <p className="rp-fine" aria-live="polite">{state === 'away' ? 'You have moved away from your video.' : `In step${moved ? `, moved ${moved > 0 ? '+' : '−'}${Math.abs(moved)} s` : ''}. Pause both together.`}</p>
          <div className="rp-card-row">
            {state === 'away' && <button type="button" className="rp-btn rp-solid" onClick={onBack}>Back to my video</button>}
            <button type="button" className="rp-btn" onClick={onStop}>Stop matching</button>
          </div>
        </div>
      )}
    </Panel>
  )
}

const KEYS: [string, string][] = [
  ['Space', 'Play or pause'], ['← →', 'Back or forward 5 seconds'], ['Shift ← →', 'Previous or next lap'], ['↑ ↓', 'Ride with the car ahead or behind'],
  ['1 to 4', 'Onboard, chase, helicopter, map'], ['N', 'Next moment'], ['D', 'Duel: compare this lap with a rival’s'], ['F', 'Full screen'], ['?', 'This help'],
]
const STUDIO_KEYS: typeof KEYS = [['B', 'Pin this second'], ['W', 'Write up your notes']]
const WORDS: [string, string][] = [
  ['Gap', 'How many seconds later a car passes the same point of the track.'],
  ['DRS', 'A flap in the rear wing. It opens on marked straights for more speed.'],
  ['Tyres', 'Soft is quick but wears out. Hard is slower and lasts.'],
  ['Safety car', 'A slower car leads the field after an accident. Everyone closes up and no one may pass.'],
]

export function HelpPanel({ race, studio, onClose }: { race: RaceData; studio: boolean; onClose: () => void }) {
  return (
    <Panel title="How this works" onClose={onClose} className="rp-help">
      <div className="rp-help-cols">
        <div>
          <h3 className="rp-label">Keys</h3>
          <dl className="rp-keys">{(studio ? [...KEYS, ...STUDIO_KEYS] : KEYS).map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
        </div>
        <div>
          <h3 className="rp-label">Words</h3>
          <dl>{WORDS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          <h3 className="rp-label">What you are seeing</h3>
          <p>Every car is placed from its own position data, measured about three times a second and joined up in between. Brakes are recorded as on or off, not how hard.</p>
          {race.gaps.length > 0 && <ul className="rp-gaps">{race.gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
        </div>
      </div>
    </Panel>
  )
}

const HINT_KEY = 'rp-hints-seen'
const HINTS: { at: string; title: string; text: string }[] = [
  { at: 'tower', title: 'Pick your car', text: 'Tap any driver to ride with them. The race carries on.' },
  { at: 'line', title: 'Go anywhere', text: 'Drag along the race. Marks ahead stay unnamed, so nothing is spoiled.' },
  { at: 'sync', title: 'Watching the race too?', text: 'Match the replay to the video on your other screen.' },
]
export function Hints() {
  const [i, setI] = useState(() => {
    try { return localStorage.getItem(HINT_KEY) ? HINTS.length : 0 } catch { return 0 }
  })
  const h = HINTS[i]
  const next = (to: number) => {
    setI(to)
    if (to >= HINTS.length) try { localStorage.setItem(HINT_KEY, '1') } catch { /* private window: show again next time */ }
  }
  if (!h) return null
  return (
    <div className="rp-hint" data-at={h.at} role="note">
      <b>{h.title}</b>
      <p>{h.text}</p>
      <div className="rp-card-row">
        <span className="rp-mono rp-count">{i + 1} of {HINTS.length}</span>
        <button type="button" className="rp-btn" onClick={() => next(HINTS.length)}>Skip</button>
        <button type="button" className="rp-btn rp-solid" onClick={() => next(i + 1)}>{i === HINTS.length - 1 ? 'Got it' : 'Next'}</button>
      </div>
    </div>
  )
}
