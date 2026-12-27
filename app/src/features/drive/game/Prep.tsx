// The stop before driving: your laps here, what to chase, which aids, and which button does what.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fmtLapTime } from '../../replay/core/format'
import { LapBook } from '../core/book'
import { attemptBests, clearTrack, trackBests, type ChaseMode, type Settings } from '../core/store'
import type { PracticeCorner } from '../core/practice'
import { targetsOf } from '../core/targets'
import type { Assists, InputSource, LoadedTrack } from '../core/types'
import { ChaseChoices, DriverList } from './Chase'
import { coachFor, cornersFor } from './coachFor'
import { ControlsDiagram } from './Controls'
import { Corners, stretchPath } from './Corners'
import { aidsText, AidsFields, CoachFields, PresetField } from './Fields'
import { miniMap } from './map'
import { EDGES } from './Picker'
import { Progress } from './Progress'
import { TargetLadder } from './Targets'
import { Tester, useTester } from './Tester'
import { useDevice, useMenu } from './useMenu'
import { fairDriver } from './words'

interface Props {
  track: LoadedTrack
  input: InputSource
  mode: ChaseMode
  /** The driver asked for, which may not have raced here. */
  driver: string | null
  assists: Assists
  settings: Settings
  onSettings: (s: Settings) => void
  busy: boolean
  problem: string | null
  onChase: (mode: ChaseMode, driver: string | null) => void
  onAssists: (a: Assists) => void
  /** With a corner, straight into practice of it. */
  onDrive: (driver: string, corner?: string) => void
}

export default function Prep({ track, input, mode, driver, assists, settings, onSettings, busy, problem, onChase, onAssists, onDrive }: Props) {
  const go = useNavigate()
  const root = useRef<HTMLElement>(null)
  const device = useDevice(input)
  const { file, model } = track
  const [cleared, setCleared] = useState(0)
  const [asking, setAsking] = useState(false)
  const ask = (on: boolean) => {
    setAsking(on)
    // The button that was pressed is gone: keep the focus where the question is.
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(on ? '[data-keep]' : '[data-clear], [data-first]')?.focus())
  }
  const [picking, setPicking] = useState(false)
  const [seen, setSeen] = useState<PracticeCorner | null>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const pick = (on: boolean) => {
    setAsking(false)
    setSeen(null)
    setPicking(on)
    if (on) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.dr-corners button')?.focus())
    else opener.current?.focus()
  }
  const back = () => (picking ? pick(false) : asking ? ask(false) : go('/drive'))
  const tester = useTester()
  const [each, setEach] = useState(false)
  useMenu(root, input, { back }, !tester.open)
  const [map] = useState(() => miniMap(model, file.track.rotationDeg, 300, 200, 8))
  const targets = useMemo(() => targetsOf(coachFor(track).plan), [track])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `cleared` is there to read the emptied storage again
  const book = useMemo(() => new LapBook(file.raceId, assists, model.length), [file, assists, model, cleared])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const anyBest = useMemo(() => trackBests().get(file.raceId), [file, cleared])
  const corners = cornersFor(track)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tries = useMemo(() => attemptBests(file.raceId, assists, corners), [file, assists, corners, cleared])
  const code = driver && file.ghosts.some((g) => g.driver === driver) ? driver : fairDriver(file.ghosts, book.bestS)
  const chosen = file.ghosts.find((g) => g.driver === code)!
  const chased = mode === 'last' ? book.last : book.best
  useEffect(() => { document.title = `${file.circuit} time trial` }, [file])
  const plan = mode === 'driver'
    ? `Chasing ${chosen.name}. You drive one modern car, the same against everyone. Its times do not match a real car’s to the tenth.`
    : chased ? `Chasing ${mode === 'last' ? 'your last lap' : 'your best'}, ${fmtLapTime(chased.trace.timeS)}.`
      : 'Nobody to chase on the first lap. Take your time and learn the road.'

  return (
    <main className="rp-root dr-page dr-prep" ref={root}>
      <header>
        <button type="button" className="rp-btn dr-back" data-nav onClick={back}>‹ Tracks</button>
        <h1 className="rp-display" data-long={file.circuit.length > 12 || undefined}>{file.circuit}</h1>
        <p className="rp-mono dr-sub"><span>{file.name} {file.season}</span><span>{(model.length / 1000).toFixed(3)} km · {file.track.corners.length} corners</span></p>
        <svg className="dr-prep-map" viewBox={`0 0 ${map.w} ${map.h}`} aria-hidden="true"><path className="dr-map-road" d={map.path} /><path className="dr-map-line" d={map.line} />{seen && <path className="dr-map-stretch" d={stretchPath(track, map, seen)} />}</svg>
        <p className="dr-fine">{EDGES[file.widthSource]}.</p>
        <TargetLadder targets={targets} bestS={book.bestS} otherBestS={anyBest} />
      </header>

      {picking ? (
        <section className="dr-you" data-picking="yes">
          <h2 className="rp-display">Practise a corner</h2>
          <p className="dr-fine">Each try starts just before the corner, already moving, and you go straight back after it. Your laps are left alone.</p>
          <Corners track={track} corners={corners} bests={tries} disabled={busy} onLook={setSeen} onPick={(c) => onDrive(code, c.id)} />
        </section>
      ) : <section className="dr-you" data-mode={mode}>
        {book.bestS == null && mode !== 'driver' && (
          <div className="dr-firsttime">
            <h2 className="rp-display">Set your first lap</h2>
            <p>Keep at least one wheel on the track all the way round and the lap counts. It becomes the one to beat, and its ghost sets off with you on the next.</p>
            {anyBest != null && <p>You have a {fmtLapTime(anyBest)} here with other driving aids. Laps with different aids are kept apart.</p>}
          </div>
        )}
        <h2 className="rp-display">Who are you chasing?</h2>
        <ChaseChoices book={book} file={file} mode={mode} driver={code} onPick={(m) => onChase(m, driver)} />
        {mode === 'driver' ? <DriverList file={file} driver={code} onPick={(c) => onChase('driver', c)} /> : <Progress book={book} targets={targets} />}
        {mode !== 'driver' && (anyBest != null || tries.size > 0) && (asking ? (
          <div className="dr-clear" role="alertdialog" aria-label="Clear laps">
            <p>Clear every lap and corner time of yours on this track, with all driving aids? This cannot be undone.</p>
            <button type="button" className="rp-btn rp-line" data-nav data-keep onClick={() => ask(false)}>Keep them</button>
            <button type="button" className="rp-btn rp-line dr-danger" data-nav onClick={() => { clearTrack(file.raceId); setCleared((n) => n + 1); ask(false) }}>Clear them</button>
          </div>
        ) : <button type="button" className="rp-btn dr-clear-ask" data-nav data-clear onClick={() => ask(true)}>Clear my laps here</button>)}
      </section>}

      <section className="dr-setup">
        <h2 className="rp-display">How much help?</h2>
        <PresetField assists={assists} settings={settings} onPick={(a, s) => { onAssists(a); onSettings(s) }} />
        <CoachFields value={settings} onChange={onSettings} />
        <div className="dr-each">
          <button type="button" className="rp-btn" data-nav aria-expanded={each} onClick={() => setEach(!each)}><b>Driving aids</b><small>{each ? 'Laps with different aids are kept apart' : aidsText(assists)}</small><span>{each ? 'Close' : 'Change'}</span></button>
          {each && <AidsFields value={assists} onChange={onAssists} />}
        </div>
        <h2 className="rp-display">Controls</h2>
        <p className="dr-device" data-kind={device.kind}><i />{device.kind === 'pad' ? <span><b>{device.label}</b> is ready</span> : <span><b>Keyboard.</b> Got a controller? Press a button on it.</span>}
          <button type="button" className="rp-btn rp-line" data-nav onClick={tester.show}>Test controller</button></p>
        <ControlsDiagram device={device} manual={!assists.autoGears} />
      </section>

      <div className="dr-start">
        {problem ? <p role="alert">{problem}</p> : <p>{plan}</p>}
        <button type="button" className="rp-btn rp-line dr-practise" data-nav ref={opener} aria-expanded={picking} onClick={() => pick(!picking)}>{picking ? 'Close corners' : 'Practise a corner'}</button>
        <button type="button" className="dr-drive rp-display" data-nav data-first disabled={busy} onClick={() => onDrive(code)}>{busy ? 'Loading' : 'Drive'}</button>
      </div>
      {tester.open && <Tester input={input} settings={settings} onClose={tester.close} />}
    </main>
  )
}
