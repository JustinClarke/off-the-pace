// The race's notes: unfinished pins first, then the rest in race order. A row opens in place.
import { useEffect, useRef, useState } from 'react'
import type { Engine } from '../core/engine'
import { fmtClock } from '../core/format'
import { startOf } from '../core/start'
import type { Moment, MomentKind, RaceData, ReplayClock } from '../core/types'
import { Icon } from '../watch/icons'
import { isMatched, type Control } from './control'
import { contextAt, fmtLength, fmtT, giveaways, lapName, nameOf, round1, withDrivers } from './moments'
import { isWebLink, KINDS, TEXT_MAX, TITLE_MAX, URL_MAX, type StudioNote } from './schema'
import type { NotesStore } from './store'

type Edit = (id: string, fn: (n: StudioNote) => StudioNote) => void

/** The card exactly as the player draws it: same classes, same words. */
export function StoryPreview({ race, m }: { race: RaceData; m: Moment }) {
  return (
    <div className="rp-card rp-story rp-st-card">
      <span className="rp-label">{m.t < 0 ? startOf(race).place : m.lap == null ? fmtClock(m.t) : `Lap ${m.lap}`}<em>Note</em></span>
      <b>{m.title}</b>
      {m.body && <p>{m.body}</p>}
    </div>
  )
}

export function Hint({ found }: { found: string[] }) {
  if (!found.length) return null
  return <p className="rp-st-warn" role="status"><b>Possible spoiler.</b> {found.join('. ')}. This is only a hint: it misses things, so read it once as a newcomer.</p>
}

interface Props {
  engine: Engine; clock: ReplayClock; control: Control; store: NotesStore; notes: StudioNote[]; edit: Edit
  editing: string | null; setEditing: (id: string | null) => void; move: (n: StudioNote, to: number) => StudioNote
}

export function Notes({ engine, clock, control, store, notes, edit, editing, setEditing, move }: Props) {
  const [gone, setGone] = useState<StudioNote[]>([])
  // A pin being written up stays where it is until it is closed, so the form does not jump away under the cursor.
  const [wasDraft, setWasDraft] = useState<string | null>(null)
  const open = (n: StudioNote | null) => { setWasDraft(n?.draft ? n.id : null); setEditing(n?.id ?? null) }
  const isDraft = (n: StudioNote) => n.draft || (n.id === wasDraft && n.id === editing)
  const byTime = [...notes].sort((a, b) => a.t - b.t)
  const groups = [{ name: 'To finish', list: byTime.filter(isDraft) }, { name: 'Written', list: byTime.filter((n) => !isDraft(n)) }].filter((g) => g.list.length)
  const remove = (n: StudioNote) => {
    setGone((g) => [...g, n])
    if (editing === n.id) open(null)
    store.edit((d) => ({ ...d, notes: d.notes.filter((x) => x.id !== n.id) }), true)
  }
  const last = gone[gone.length - 1]
  const undo = () => {
    store.edit((d) => (d.notes.some((x) => x.id === last.id) ? d : { ...d, notes: [...d.notes, last] }), true)
    setGone((g) => g.slice(0, -1))
  }
  return (
    <div className="rp-st-scroll">
      {last && (
        <div className="rp-st-undo" role="status"><span>Deleted “{last.title}”</span><button type="button" className="rp-btn rp-line" onClick={undo}>Undo</button><button type="button" className="rp-btn" aria-label="Dismiss" onClick={() => setGone([])}><Icon name="close" size={16} /></button></div>
      )}
      {!notes.length && <p className="rp-st-empty">No notes for this race yet. Press <kbd>B</kbd> while the race runs to pin a second, then write it up here.</p>}
      {groups.map((g) => (
        <section key={g.name}>
          <h3 className="rp-label">{g.name} <span>{g.list.length}</span></h3>
          <ul className="rp-st-list">
            {g.list.map((n) => (
              <li key={n.id} data-open={editing === n.id || undefined}>
                <div className="rp-st-row">
                  <button type="button" className="rp-btn rp-mono rp-st-jump" onClick={() => control.seek(n.t)} aria-label={`Jump to ${fmtT(n.t)}`}><Icon name="play" size={12} />{fmtT(n.t).replace(/\.\d$/, '')}</button>
                  <button type="button" className="rp-st-name" aria-expanded={editing === n.id} onClick={() => open(editing === n.id ? null : n)}><b>{n.title}</b><small>{n.draft ? n.body || 'Not written up yet' : [lapName(engine.race, n.t, n.lap), n.drivers.join(' ')].filter(Boolean).join(', ')}</small></button>
                </div>
                {editing === n.id && <Editor key={n.id} {...{ engine, clock, control, n, edit, move }} onDelete={() => remove(n)} onDone={() => { edit(n.id, (x) => ({ ...x, draft: undefined })); store.flush(); open(null) }} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function Editor({ engine, clock, control, n, edit, move, onDelete, onDone }: {
  engine: Engine; clock: ReplayClock; control: Control; n: StudioNote; edit: Edit; move: Props['move']; onDelete: () => void; onDone: () => void
}) {
  const { race } = engine
  const [title, setTitle] = useState(n.title)
  const [link, setLink] = useState(n.source ?? '')
  const field = useRef<HTMLInputElement>(null)
  // A merge may change the title from outside; an emptied field keeps the last good one in the file.
  const known = useRef(n.title)
  useEffect(() => { if (n.title !== known.current) { known.current = n.title; setTitle(n.title) } }, [n.title])
  useEffect(() => { field.current?.focus({ preventScroll: true }); field.current?.select(); field.current?.closest('li')?.scrollIntoView({ block: 'nearest' }) }, [])
  const set = (p: Partial<StudioNote>) => edit(n.id, (x) => ({ ...x, ...p }))
  const nudge = (d: number) => {
    const next = move(n, n.t + d)
    edit(n.id, (x) => move(x, x.t + d))
    // Paused and not tied to a video, show the second being chosen.
    if (!clock.playing() && !isMatched()) clock.seek(next.t)
  }
  const ctx = contextAt(engine, n.drivers[0], n.t)
  const badLink = link.trim() !== '' && !isWebLink(link.trim())
  const spare = race.drivers.filter((d) => !n.drivers.includes(d.code))
  const early = engine.flagT == null || n.t < engine.flagT
  const done = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onDone() } }
  return (
    <div className="rp-st-edit" onKeyDown={done}>
      <label>Title<input ref={field} value={title} maxLength={TITLE_MAX} onChange={(e) => {
        const v = e.target.value
        setTitle(v)
        if (v.trim()) { known.current = v; set({ title: v, draft: undefined }) }
      }} onBlur={() => { if (!title.trim()) setTitle(n.title) }} /></label>
      <label>Text<textarea rows={3} value={n.body} maxLength={TEXT_MAX} onChange={(e) => set({ body: e.target.value })} /></label>
      {early && <Hint found={giveaways(race, `${n.title}. ${n.body}`)} />}

      <div className="rp-st-field"><span>Starts</span><b className="rp-mono">{fmtT(n.t)}</b>
        <span className="rp-st-nudge">{[-5, -0.5, 0.5, 5].map((d) => <button type="button" key={d} className="rp-btn rp-line rp-mono" onClick={() => nudge(d)} aria-label={`Move ${Math.abs(d)} seconds ${d < 0 ? 'earlier' : 'later'}`}>{d < 0 ? '−' : '+'}{String(Math.abs(d)).replace('0.5', '.5')}</button>)}</span>
      </div>
      <div className="rp-st-field"><span>Ends</span><b className="rp-mono">{fmtT(n.tEnd)}</b>
        <span className="rp-st-nudge"><small>{fmtLength(n.tEnd - n.t)}</small><button type="button" className="rp-btn rp-line" onClick={() => { const t = round1(clock.now()); if (t > n.t) set({ tEnd: t }) }}>To here</button></span>
      </div>

      <div className="rp-st-field"><span>Drivers</span>
        <span className="rp-st-chips">
          {n.drivers.map((c) => <button type="button" key={c} className="rp-btn rp-line rp-mono" onClick={() => edit(n.id, (x) => withDrivers(engine, x, x.drivers.filter((d) => d !== c)))} aria-label={`Remove ${nameOf(race, c)}`}>{c}<Icon name="close" size={12} /></button>)}
          <select aria-label="Add a driver" value="" onChange={(e) => { const c = e.target.value; edit(n.id, (x) => withDrivers(engine, x, [...x.drivers, c])) }}>
            <option value="" disabled>Add</option>
            {spare.map((d) => <option key={d.code} value={d.code}>{d.code} {nameOf(race, d.code)}</option>)}
          </select>
        </span>
      </div>
      <div className="rp-st-field"><span>Kind</span>
        <select aria-label="Kind" value={n.kind} onChange={(e) => set({ kind: e.target.value as MomentKind })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      <div className="rp-st-field"><span>Matters</span>
        <span className="rp-st-seg" role="group" aria-label="Importance, 1 to 5">{[1, 2, 3, 4, 5].map((v) => <button type="button" key={v} className="rp-btn rp-mono" aria-pressed={n.importance === v} onClick={() => set({ importance: v })}>{v}</button>)}</span>
      </div>
      <label>Source link<input type="url" inputMode="url" placeholder="https://" value={link} maxLength={URL_MAX} aria-invalid={badLink} onChange={(e) => {
        setLink(e.target.value)
        const v = e.target.value.trim()
        if (!v) set({ source: undefined })
        else if (isWebLink(v)) set({ source: v })
      }} /></label>
      {badLink && <p className="rp-st-warn"><b>Not saved.</b> A source needs a full web address, starting with https://</p>}

      <details className="rp-st-more"><summary>What the timing shows here</summary><p>{ctx.body || 'No data.'}</p><p className="rp-mono">{ctx.order.join(' ')}</p></details>
      <h4 className="rp-label">What viewers see</h4>
      <StoryPreview race={race} m={n} />
      <div className="rp-st-actions">
        <button type="button" className="rp-btn rp-solid" onClick={onDone}>Done</button>
        <button type="button" className="rp-btn rp-line" onClick={() => control.seek(n.t)}>Watch it</button>
        <button type="button" className="rp-btn rp-st-del" onClick={onDelete}>Delete</button>
      </div>
    </div>
  )
}
