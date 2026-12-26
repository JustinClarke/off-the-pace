// The owner's notes panel, dev server only (?studio=1). B pins this second; typing names it; Cmd/Ctrl+Enter gives the keyboard back.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Engine } from '../core/engine'
import { accent } from '../core/format'
import { startOf } from '../core/start'
import type { RaceNotes, ReplayClock } from '../core/types'
import { Icon } from '../watch/icons'
import { createControl, press, type PlayerHooks } from './control'
import { Journeys } from './Journeys'
import { Notes } from './Notes'
import { fmtT, makePin, moveNote, pinTime, REACTION_DEFAULT, REACTION_MAX, withText } from './moments'
import { sameDoc } from './merge'
import { CHANGED, type StudioNote } from './schema'
import { createStore, type NotesStore, type StoreState } from './store'
import './studio.css'

export interface StudioProps extends PlayerHooks {
  engine: Engine
  clock: ReplayClock
  driver: string
  /** The whole document, drafts included, once it has loaded and after each change. Drafts are filtered by mergeNotes. */
  onNotes?: (notes: RaceNotes) => void
}

const REACTION_KEY = 'rp-studio-reaction'
const TYPING_KEY = 'rp-studio-typing'
const RESUME_KEY = 'rp-studio-resume'
const NEWS_MS = 15_000
/** The player hears of a change once the typing pauses for this long. */
const TELL_MS = 500
/** An empty box gives the keyboard back by itself after this long. */
const IDLE_MS = 5000
/** In an empty box these belong to the player, not to the text. */
const PLAYER_KEYS = new Set([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])

const remember = (area: 'localStorage' | 'sessionStorage', key: string, v: string | null) => {
  try { v == null ? window[area].removeItem(key) : window[area].setItem(key, v) } catch { /* only a convenience */ }
}
const recall = (area: 'localStorage' | 'sessionStorage', key: string) => { try { return window[area].getItem(key) } catch { return null } }

const rowsFor = (text: string) => Math.min(4, text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 24)), 0))
const inField = (el: EventTarget | null) => el instanceof Element && el.closest('input, textarea, select, [contenteditable]') != null

/** When the dev server restarts, Vite reloads the page. Come back at the same second, still playing. */
function useKeepPlace(clock: ReplayClock) {
  useEffect(() => {
    if (recall('sessionStorage', RESUME_KEY)) clock.play()
    remember('sessionStorage', RESUME_KEY, null)
    let timer = 0
    const keep = () => {
      const url = new URL(window.location.href)
      url.searchParams.set('t', clock.now().toFixed(1))
      window.history.replaceState(window.history.state, '', url)
      remember('sessionStorage', RESUME_KEY, clock.playing() ? '1' : null)
    }
    const lost = () => { keep(); window.clearInterval(timer); timer = window.setInterval(keep, 500) }
    import.meta.hot?.on('vite:ws:disconnect', lost)
    import.meta.hot?.on('vite:beforeFullReload', keep)
    return () => { window.clearInterval(timer); import.meta.hot?.off('vite:ws:disconnect', lost); import.meta.hot?.off('vite:beforeFullReload', keep) }
  }, [clock])
}

export default function StudioPanel(props: StudioProps) {
  const { raceId } = props.engine.race
  const [store, setStore] = useState<NotesStore | null>(null)
  useEffect(() => {
    const s = createStore(raceId)
    const changed = (e: { raceId: string; rev: string | null }) => { if (e.raceId === raceId) s.diskChanged(e.rev) }
    const bye = () => s.parting()
    import.meta.hot?.on(CHANGED, changed)
    window.addEventListener('pagehide', bye)
    setStore(s)
    return () => { import.meta.hot?.off(CHANGED, changed); window.removeEventListener('pagehide', bye); s.dispose() }
  }, [raceId])
  useKeepPlace(props.clock)
  return store ? <Panel {...props} store={store} /> : null
}

function useTell(state: StoreState, onNotes: StudioProps['onNotes']) {
  const cb = useRef(onNotes)
  useEffect(() => { cb.current = onNotes })
  const told = useRef<StoreState['doc'] | null>(null)
  const { doc, opened } = state
  useEffect(() => {
    // Until the file has been read the document is only part of what the player already shows.
    if (!opened) return
    const id = window.setTimeout(() => {
      if (told.current && sameDoc(told.current, doc)) return
      told.current = doc
      cb.current?.(doc)
    }, told.current ? TELL_MS : 0)
    return () => window.clearTimeout(id)
  }, [doc, opened])
}

const SAVE_TEXT: Record<StoreState['save'], string> = {
  loading: 'Opening', saved: 'Saved', saving: 'Saving', offline: 'Not saved to file', refused: 'Not saved', damaged: 'Not saved',
}

function Alerts({ state, store }: { state: StoreState; store: NotesStore }) {
  const { save, problem, news, mirrored } = state
  return (
    <>
      {save === 'offline' && (
        <div className="rp-st-alert" data-tone="amber" role="status">
          <p>{mirrored ? 'The server is not answering. Your notes are safe in this browser and will be sent when it is back.' : 'The server is not answering and this browser cannot keep a copy. Keep this tab open.'}</p>
          <button type="button" className="rp-btn rp-line" onClick={store.retryNow}>Try now</button>
        </div>
      )}
      {save === 'refused' && <div className="rp-st-alert" data-tone="red" role="alert"><p>The file was not changed. {problem}. {mirrored && 'Your notes are safe in this browser.'}</p><button type="button" className="rp-btn rp-line" onClick={store.retryNow}>Try again</button></div>}
      {save === 'damaged' && (
        <div className="rp-st-alert" data-tone="red" role="alert">
          <p>The notes file cannot be read. {problem}. Fix it by hand and it opens here by itself, or set it aside as a backup and carry on with the notes shown here.</p>
          <button type="button" className="rp-btn rp-line" onClick={store.setAside}>Set it aside</button>
        </div>
      )}
      {!mirrored && save !== 'offline' && <div className="rp-st-alert" data-tone="amber" role="status"><p>This browser cannot keep a safety copy, so only the file holds your notes.</p></div>}
      {news && <div className="rp-st-alert" role="status"><p>{news}</p><button type="button" className="rp-btn" aria-label="Dismiss" onClick={store.clearNews}><Icon name="close" size={16} /></button></div>}
    </>
  )
}

function Panel({ engine, clock, driver, store, onSeek, onDriver, onView, onNotes, view }: StudioProps & { store: NotesStore }) {
  const state = useSyncExternalStore(store.subscribe, store.get)
  const { doc } = state
  useTell(state, onNotes)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'notes' | 'journeys'>('notes')
  const [editing, setEditing] = useState<string | null>(null)
  const [reaction, setReaction] = useState(() => {
    const v = Number(recall('localStorage', REACTION_KEY) ?? NaN)
    return v >= 0 && v <= REACTION_MAX ? v : REACTION_DEFAULT
  })
  const [text, setText] = useState('')
  const [held, setHeld] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  /** The pin the box writes to while it has the keyboard. */
  const [writing, setWriting] = useState<string | null>(null)
  /** The newest pin, shown under the box. */
  const [target, setTarget] = useState<string | null>(null)
  const [flash, setFlash] = useState(0)
  const idle = useRef(0)
  const control = useMemo(() => createControl(clock, { onSeek, onDriver, onView, view }), [clock, onSeek, onDriver, onView, view])

  const pinned = target ? doc.notes.find((n) => n.id === target) : undefined

  const edit = useCallback((id: string, fn: (n: StudioNote) => StudioNote) => {
    store.edit((d) => (d.notes.some((n) => n.id === id) ? { ...d, notes: d.notes.map((n) => (n.id === id ? fn(n) : n)) } : d))
  }, [store])

  const drop = useCallback(() => {
    const note = makePin(engine, driver, pinTime(engine.race, clock, reaction))
    store.edit((d) => ({ ...d, notes: [...d.notes, note] }), true)
    setTarget(note.id)
    setFlash((n) => n + 1)
    return note.id
  }, [engine, clock, driver, reaction, store])

  /** The box lost the keyboard, by key or by click. Its words are already in the note. */
  const left = useCallback(() => {
    // Another window took over: the box still has its place, so carry on where it was.
    if (document.activeElement === box.current) return
    window.clearTimeout(idle.current)
    store.flush()
    setHeld(false)
    setText('')
    setWriting(null)
    remember('sessionStorage', TYPING_KEY, null)
  }, [store])
  const release = useCallback(() => box.current?.blur(), [])

  const waitIdle = useCallback(() => {
    window.clearTimeout(idle.current)
    idle.current = window.setTimeout(() => { if (box.current && !box.current.value.trim()) release() }, IDLE_MS)
  }, [release])
  useEffect(() => () => window.clearTimeout(idle.current), [])

  const capture = useCallback(() => {
    const id = drop()
    setWriting(id)
    setText('')
    remember('sessionStorage', TYPING_KEY, id)
    box.current?.focus({ preventScroll: true })
    waitIdle()
  }, [drop, waitIdle])

  // Reloaded in the middle of a sentence: carry on with the same pin.
  const resumed = useRef(false)
  useEffect(() => {
    if (resumed.current || state.save === 'loading') return
    resumed.current = true
    const id = recall('sessionStorage', TYPING_KEY)
    const n = id ? doc.notes.find((x) => x.id === id) : undefined
    if (!n || n.draft) return
    setTarget(n.id)
    setWriting(n.id)
    setText([n.title, n.body].filter(Boolean).join('\n'))
    box.current?.focus({ preventScroll: true })
  }, [state.save, doc])

  const keys = useRef({ capture, open: () => setOpen((o) => !o) })
  useEffect(() => { keys.current.capture = capture })
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || inField(e.target)) return
      const k = e.key.toLowerCase()
      if (k === 'b') keys.current.capture()
      else if (k === 'w') keys.current.open()
      else return
      // The letter must not land in the box that has just taken focus.
      e.preventDefault()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])

  const typed = (value: string) => {
    setText(value)
    window.clearTimeout(idle.current)
    // Clicked straight into the box: the pin belongs to the moment the writing started.
    const id = writing && doc.notes.some((n) => n.id === writing) ? writing : drop()
    setWriting(id)
    remember('sessionStorage', TYPING_KEY, id)
    edit(id, (n) => withText(engine, n, value))
    if (!value.trim()) waitIdle()
  }

  const boxKeys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault()
      e.stopPropagation()
      release()
    } else if (!text && PLAYER_KEYS.has(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      e.stopPropagation()
      release()
      press(e.key, e.shiftKey)
    } else if (!e.metaKey && !e.ctrlKey) e.stopPropagation()
  }

  const { news } = state
  useEffect(() => {
    if (!news) return
    const id = window.setTimeout(store.clearNews, NEWS_MS)
    return () => window.clearTimeout(id)
  }, [news, store])

  const setBack = (d: number) => {
    const v = Math.min(REACTION_MAX, Math.max(0, reaction + d))
    setReaction(v)
    remember('localStorage', REACTION_KEY, String(v))
  }
  const drafts = doc.notes.filter((n) => n.draft).length
  const color = engine.race.drivers.find((d) => d.code === pinned?.drivers[0])?.color
  const showNote = (id: string) => { setOpen(true); setTab('notes'); setEditing(id) }

  return (
    <aside className="rp-st" data-open={open || undefined} aria-label="Your notes" onMouseDown={(e) => {
      // A clicked button must not keep the keyboard, or Space would press it again instead of pausing the race.
      const b = (e.target as Element).closest('button')
      if (b && !b.draggable) e.preventDefault()
    }}>
      <header className="rp-st-top">
        <span className="rp-st-save" data-state={state.save} role="status"><i aria-hidden="true" />{SAVE_TEXT[state.save]}</span>
        <button type="button" className="rp-btn rp-st-toggle" aria-expanded={open} onClick={() => setOpen(!open)} title="W">
          {open ? 'Close' : <>Write up{drafts > 0 && <b className="rp-mono" aria-label={`${drafts} to finish`}>{drafts}</b>}</>}
        </button>
      </header>
      {!open && <div className="rp-st-float"><Alerts state={state} store={store} /></div>}
      <div className="rp-st-capture" data-tall={rowsFor(text) > 1 || undefined}>
        <textarea ref={box} rows={rowsFor(text)} value={text} aria-label="Name this moment. The first line is the title." placeholder={held ? 'Type a title' : 'B pins this second'}
          onChange={(e) => typed(e.target.value)} onKeyDown={boxKeys}
          onFocus={() => setHeld(true)} onBlur={left} maxLength={4000} />
        <button type="button" className="rp-btn rp-solid rp-st-pin" onClick={capture} aria-label="Pin this second (B)">Pin</button>
      </div>
      {pinned && (held || flash > 0) && (
        <button type="button" className="rp-st-last" key={flash} style={color ? { '--pin': accent(color) } as React.CSSProperties : undefined} onClick={() => { release(); showNote(pinned.id) }} title="Open this note">
          <b className="rp-mono">{fmtT(pinned.t).replace(/\.\d$/, '')}</b>
          <span>{pinned.t < 0 ? startOf(engine.race).place : `Lap ${pinned.lap}`}</span>
          {pinned.drivers[0] && <span className="rp-mono rp-st-car">{pinned.drivers[0]}</span>}
          <Icon name="next" size={14} />
        </button>
      )}
      <div className="rp-st-foot">
        <span className="rp-st-hint">{held ? <><kbd>⌘↵</kbd> when done</> : pinned && flash > 0 && !pinned.draft ? `“${pinned.title}”` : `Pins land ${reaction} s back`}</span>
        <span className="rp-st-back" role="group" aria-label={`Reaction time: pins land ${reaction} seconds back`} title="How far back a pin lands, for your reaction time">
          <button type="button" className="rp-btn" aria-label="Less reaction time" disabled={reaction <= 0} onClick={() => setBack(-1)}>−</button>
          <span className="rp-mono">{reaction}s</span>
          <button type="button" className="rp-btn" aria-label="More reaction time" disabled={reaction >= REACTION_MAX} onClick={() => setBack(1)}>+</button>
        </span>
      </div>
      {open && (
        <div className="rp-st-body">
          <Alerts state={state} store={store} />
          <div className="rp-st-tabs" role="tablist">
            <button type="button" role="tab" className="rp-btn" aria-selected={tab === 'notes'} onClick={() => setTab('notes')}>Notes <span className="rp-mono">{doc.notes.length}</span></button>
            <button type="button" role="tab" className="rp-btn" aria-selected={tab === 'journeys'} onClick={() => setTab('journeys')}>Journeys <span className="rp-mono">{doc.journeys.length}</span></button>
          </div>
          {tab === 'notes'
            ? <Notes engine={engine} clock={clock} control={control} store={store} notes={doc.notes} edit={edit} editing={editing} setEditing={setEditing} move={(n, to) => moveNote(engine, n, to)} />
            : <Journeys engine={engine} clock={clock} control={control} store={store} doc={doc} driver={driver} />}
        </div>
      )}
    </aside>
  )
}
