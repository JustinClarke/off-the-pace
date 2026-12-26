// Turns notes, data moments and "from here to here" into a guided route, and plays it with the player's own journey code.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mergeNotes } from '../core/content'
import type { Engine } from '../core/engine'
import type { CameraView, Journey, JourneyStep, ReplayClock } from '../core/types'
import { Icon } from '../watch/icons'
import { JourneyCard } from '../watch/Rail'
import { useJourney } from '../watch/useJourney'
import type { Control } from './control'
import { Hint } from './Notes'
import { fmtLength, fmtT, giveaways, lapShort, move, nameOf, newId, round1, stepFromMoment, stepHere, watchTime } from './moments'
import { JOURNEY_KINDS, journeyNeeds, TEXT_MAX, TITLE_MAX, UNTITLED, VIEW_NAMES, type StudioDoc } from './schema'
import type { NotesStore } from './store'

const SPEEDS = [1, 2, 5, 10, 30]
const VIEWS = Object.keys(VIEW_NAMES) as CameraView[]
/** A step moved past its own end runs for this long, until it is changed. */
const FIRST_S = 20

const counted = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '')

interface Props { engine: Engine; clock: ReplayClock; control: Control; store: NotesStore; doc: StudioDoc; driver: string }

export function Journeys({ engine: raw, clock, control, store, doc, driver }: Props) {
  // The page was loaded before today's notes, so give the journey card a race that has them.
  const engine = useMemo<Engine>(() => ({ ...raw, race: mergeNotes(raw.race, doc) }), [raw, doc])
  const [openId, setOpenId] = useState<string | null>(null)
  const [gone, setGone] = useState<{ j: Journey; at: number } | null>(null)
  const api = useJourney({
    clock, journeys: doc.journeys, initial: null, initialT: null,
    onStep: useCallback((d: string, v: CameraView) => { control.setDriver(d); control.setView(v) }, [control]),
    onStart: useCallback(() => control.leaveVideo(), [control]),
  })
  const { state, close } = api
  const shown = doc.journeys.find((x) => x.id === openId)
  const playing = state ? doc.journeys.find((x) => x.id === state.id) : undefined
  // The step being played was removed.
  const lost = state != null && !playing?.steps[state.step]

  const start = (id: string, step: number) => { api.start(id); if (step) api.goStep(step) }
  const change = (id: string, fn: (j: Journey) => Journey) => {
    // The running journey reads its steps on every frame. Stop it before one can disappear.
    if (state?.id === id) close()
    store.edit((d) => ({ ...d, journeys: d.journeys.map((j) => (j.id === id ? fn(j) : j)) }))
  }
  useEffect(() => { if (lost) close() }, [lost, close])

  const setDraft = (id: string, draft: boolean) =>
    store.edit((d) => ({ ...d, journeys: d.journeys.map((j) => (j.id === id && (draft || !journeyNeeds(j)) ? { ...j, draft: draft || undefined } : j)) }), true)

  const create = () => {
    const j: Journey = { id: newId('journey'), draft: true, title: UNTITLED, hook: '', driver: null, kind: 'story', steps: [], origin: 'curated' }
    store.edit((d) => ({ ...d, journeys: [...d.journeys, j] }), true)
    setOpenId(j.id)
  }
  const remove = (j: Journey) => {
    if (state?.id === j.id) close()
    setGone({ j, at: doc.journeys.indexOf(j) })
    setOpenId(null)
    store.edit((d) => ({ ...d, journeys: d.journeys.filter((x) => x.id !== j.id) }), true)
  }
  const undo = () => {
    if (!gone) return
    store.edit((d) => (d.journeys.some((x) => x.id === gone.j.id) ? d : { ...d, journeys: [...d.journeys.slice(0, gone.at), gone.j, ...d.journeys.slice(gone.at)] }), true)
    setGone(null)
  }

  const groups = [{ name: 'To finish', list: doc.journeys.filter((j) => j.draft) }, { name: 'Finished', list: doc.journeys.filter((j) => !j.draft) }].filter((g) => g.list.length)

  return (
    <>
      {playing && !lost && <div className="rp-st-playing"><JourneyCard api={api} engine={engine} clock={clock} /></div>}
      <div className="rp-st-scroll">
        {gone && <div className="rp-st-undo" role="status"><span>Deleted “{gone.j.title}”</span><button type="button" className="rp-btn rp-line" onClick={undo}>Undo</button><button type="button" className="rp-btn" aria-label="Dismiss" onClick={() => setGone(null)}><Icon name="close" size={16} /></button></div>}
        {shown ? (
          <Builder key={shown.id} {...{ engine, clock, control, driver, doc }} j={shown} now={state?.id === shown.id && state.mode === 'on' ? state.step : null}
            change={(fn) => change(shown.id, fn)} setDraft={(v) => setDraft(shown.id, v)} onPlay={(i) => start(shown.id, i)} onBack={() => { store.flush(); setOpenId(null) }} onDelete={() => remove(shown)} />
        ) : (
          <>
            {!doc.journeys.length && <p className="rp-st-empty">A journey is a short guided route: a few stretches of the race, in the order you choose, each with a line from you.</p>}
            {groups.map((g) => (
              <section key={g.name}>
                <h3 className="rp-label">{g.name} <span>{g.list.length}</span></h3>
                <ul className="rp-st-list">{g.list.map((j) => (
                <li key={j.id}><div className="rp-st-row">
                  <button type="button" className="rp-btn rp-st-jump" disabled={!j.steps.length} onClick={() => start(j.id, 0)} aria-label={`Play ${j.title}`}><Icon name="play" size={14} />Play</button>
                  <button type="button" className="rp-st-name" onClick={() => setOpenId(j.id)}><b>{j.title}</b><small>{j.steps.length} {j.steps.length === 1 ? 'step' : 'steps'}, {fmtLength(watchTime(j))}</small></button>
                </div></li>
                ))}</ul>
              </section>
            ))}
            <button type="button" className="rp-btn rp-line rp-st-new" onClick={create}>New journey</button>
          </>
        )}
      </div>
    </>
  )
}

function Builder({ engine, clock, control, driver, doc, j, now, change, setDraft, onPlay, onBack, onDelete }: {
  engine: Engine; clock: ReplayClock; control: Control; driver: string; doc: StudioDoc; j: Journey; now: number | null
  change: (fn: (j: Journey) => Journey) => void; setDraft: (draft: boolean) => void; onPlay: (step: number) => void; onBack: () => void; onDelete: () => void
}) {
  const { race } = engine
  const [title, setTitle] = useState(j.title === UNTITLED ? '' : j.title)
  const [from, setFrom] = useState<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [said, setSaid] = useState('')
  const list = useRef<HTMLOListElement>(null)
  const focusHandle = useRef<number | null>(null)
  useEffect(() => {
    if (focusHandle.current == null) return
    list.current?.querySelectorAll<HTMLButtonElement>('.rp-st-grip')[focusHandle.current]?.focus()
    focusHandle.current = null
  })
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { if (first.current && !first.current.value) first.current.focus({ preventScroll: true }) }, [])
  const setStep = (i: number, p: Partial<JourneyStep>) => change((x) => ({ ...x, steps: x.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) }))
  const add = (s: JourneyStep) => change((x) => ({ ...x, steps: [...x.steps, s] }))
  const reorder = (a: number, b: number) => {
    if (b < 0 || b >= j.steps.length) return
    change((x) => ({ ...x, steps: move(x.steps, a, b) }))
    setSaid(`Step ${a + 1} is now step ${b + 1} of ${j.steps.length}`)
  }
  const here = () => round1(clock.now())
  const notes = [...doc.notes].sort((a, b) => a.t - b.t)
  const data = race.moments.filter((m) => m.origin === 'data')
  const pick = (id: string) => {
    const m = [...notes, ...data].find((x) => x.id === id)
    if (m) add(stepFromMoment(race, m, control.view(), driver))
  }
  const at = (t: number) => lapShort(race, t, engine.raceLapAt(t))
  const needs = journeyNeeds(j)
  const blanks = [!j.hook.trim() && 'the hook', counted(j.steps.filter((s) => !s.caption.trim()).length, 'caption')].filter(Boolean).join(' and ')
  return (
    <div className="rp-st-build">
      <div className="rp-st-buildhead">
        <button type="button" className="rp-btn" onClick={onBack}><Icon name="back" size={16} />All journeys</button>
        <span className="rp-mono">{fmtLength(watchTime(j))}</span>
        <button type="button" className="rp-btn rp-solid" disabled={!j.steps.length} onClick={() => onPlay(0)}><Icon name="play" size={14} />Play</button>
        <div className="rp-st-state" data-draft={j.draft}>
          <p role="status"><b>{j.draft ? 'Draft' : 'Finished'}</b><span>{j.draft ? (needs ?? (blanks ? `Still blank: ${blanks}` : 'Hidden from viewers')) : 'Viewers can see it'}</span></p>
          <button type="button" className="rp-btn rp-line" disabled={j.draft && needs != null} onClick={() => setDraft(!j.draft)}>{j.draft ? 'Mark finished' : 'Back to draft'}</button>
        </div>
      </div>
      <div className="rp-st-edit">
        <label>Title<input ref={first} value={title} placeholder={UNTITLED} maxLength={TITLE_MAX} onChange={(e) => {
          const v = e.target.value
          setTitle(v)
          // Viewers can read a finished title, so an emptied box keeps the last good one.
          if (v.trim() || j.draft) change((x) => ({ ...x, title: v.trim() ? v : UNTITLED }))
        }} onBlur={() => { if (!title.trim() && !j.draft) setTitle(j.title) }} /></label>
        <label>Hook, read before watching<textarea rows={2} value={j.hook} maxLength={TEXT_MAX} placeholder="Why take this route? Do not say how it ends." onChange={(e) => change((x) => ({ ...x, hook: e.target.value }))} /></label>
        <Hint found={giveaways(race, `${j.title}. ${j.hook}`)} />
        <div className="rp-st-pair">
          <label>About<select value={j.kind} onChange={(e) => change((x) => ({ ...x, kind: e.target.value as Journey['kind'] }))}>{Object.entries(JOURNEY_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Driver<select value={j.driver ?? ''} onChange={(e) => change((x) => ({ ...x, driver: e.target.value || null }))}><option value="">No one driver</option>{race.drivers.map((d) => <option key={d.code} value={d.code}>{nameOf(race, d.code)}</option>)}</select></label>
        </div>
      </div>

      <h3 className="rp-label">Steps <span>{j.steps.length}</span></h3>
      {!j.steps.length && <p className="rp-st-empty">No steps yet. Add a stretch of the race, one of your notes, or a moment from the data.</p>}
      <ol className="rp-st-steps" ref={list}>
        {j.steps.map((s, i) => (
          <li key={`${i}-${s.momentId ?? ''}-${s.t}`} data-now={now === i || undefined} data-over={over === i && drag !== i ? (drag! < i ? 'below' : 'above') : undefined} data-drag={drag === i || undefined}
            onDragOver={(e) => { if (drag != null) { e.preventDefault(); if (over !== i) setOver(i) } }}
            onDrop={(e) => { e.preventDefault(); if (drag != null) reorder(drag, i); setDrag(null); setOver(null) }}>
            <div className="rp-st-stephead">
              <button type="button" className="rp-btn rp-st-grip" draggable aria-label={`Step ${i + 1} of ${j.steps.length}. Arrow up or down moves it.`} title="Drag, or press ↑ ↓"
                onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); setDrag(i) }} onDragEnd={() => { setDrag(null); setOver(null) }}
                onKeyDown={(e) => {
                  const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
                  if (!d) return
                  // These arrows move the step, not the driver.
                  e.preventDefault(); e.stopPropagation()
                  if (i + d < 0 || i + d >= j.steps.length) return
                  focusHandle.current = i + d
                  reorder(i, i + d)
                }}><b className="rp-mono">{i + 1}</b><span aria-hidden="true">⠿</span></button>
              <span className="rp-mono rp-st-when">{at(s.t)} {fmtT(s.t).replace(/\.\d$/, '')}<small>{fmtLength((s.tEnd - s.t) / s.speed)}</small></span>
              <button type="button" className="rp-btn" onClick={() => onPlay(i)} aria-label={`Play from step ${i + 1}`}><Icon name="play" size={14} /></button>
              <button type="button" className="rp-btn" disabled={!j.draft && j.steps.length === 1} title={!j.draft && j.steps.length === 1 ? 'A finished journey needs a step' : undefined} onClick={() => change((x) => ({ ...x, steps: x.steps.filter((_, k) => k !== i) }))} aria-label={`Remove step ${i + 1}`}><Icon name="close" size={14} /></button>
            </div>
            <textarea rows={2} aria-label={`Caption for step ${i + 1}`} placeholder="Caption: what should they watch for?" value={s.caption} maxLength={TEXT_MAX} onChange={(e) => setStep(i, { caption: e.target.value })} />
            <div className="rp-st-stepset">
              <select aria-label="Driver" value={s.driver} onChange={(e) => setStep(i, { driver: e.target.value })}>{race.drivers.map((d) => <option key={d.code} value={d.code}>{d.code}</option>)}</select>
              <select aria-label="View" value={s.view} onChange={(e) => setStep(i, { view: e.target.value as CameraView })}>{VIEWS.map((v) => <option key={v} value={v}>{VIEW_NAMES[v]}</option>)}</select>
              <select aria-label="Speed" value={s.speed} onChange={(e) => setStep(i, { speed: Number(e.target.value) })}>{[...new Set([...SPEEDS, s.speed])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{v}×</option>)}</select>
            </div>
            <div className="rp-st-stepset">
              <button type="button" className="rp-btn rp-line" onClick={() => { const t = here(); setStep(i, { t, tEnd: s.tEnd > t ? s.tEnd : round1(t + FIRST_S) }) }}>Start here</button>
              <button type="button" className="rp-btn rp-line" onClick={() => { const t = here(); if (t > s.t) setStep(i, { tEnd: t }) }}>End here</button>
            </div>
          </li>
        ))}
      </ol>
      <span className="rp-sr" aria-live="polite">{said}</span>

      <h3 className="rp-label">Add a step</h3>
      <div className="rp-st-add">
        {from == null
          ? <button type="button" className="rp-btn rp-line" onClick={() => setFrom(here())}>From here</button>
          : <><button type="button" className="rp-btn rp-solid" onClick={() => { add(stepHere(race, from, here(), driver, control.view(), 1)); setFrom(null) }}>To here</button><span className="rp-mono">from {fmtT(from)}</span><button type="button" className="rp-btn" onClick={() => setFrom(null)}>Cancel</button></>}
        <select aria-label="Add one of your notes" value="" disabled={!notes.length} onChange={(e) => pick(e.target.value)}>
          <option value="" disabled>{notes.length ? 'One of your notes' : 'No notes yet'}</option>
          {notes.map((n) => <option key={n.id} value={n.id}>{at(n.t)} {n.title}{n.draft ? ' (to finish)' : ''}</option>)}
        </select>
        <select aria-label="Add a moment from the timing data" value="" disabled={!data.length} onChange={(e) => pick(e.target.value)}>
          <option value="" disabled>A moment from the data</option>
          {data.map((m) => <option key={m.id} value={m.id}>{at(m.t)} {m.title}</option>)}
        </select>
      </div>
      <div className="rp-st-actions"><button type="button" className="rp-btn rp-st-del" onClick={onDelete}>Delete journey</button></div>
    </div>
  )
}
