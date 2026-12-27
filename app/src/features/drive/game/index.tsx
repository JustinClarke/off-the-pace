// /drive/:raceId?driver=VER&assists=tc-high,abs,stability,auto. Track picker, start screen, then the drive.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import '../../replay/core/theme.css'
import './drive.css'
import './coach.css'
import { DriveError, loadDriveIndex, loadDriveTrack, loadGhost, type DriveErrorKind } from '../core/loader'
import { assistsKey, loadAssists, loadChase, loadSettings, parseAssists, saveAssists, saveChase, saveSettings, type ChaseChoice, type ChaseMode, type Settings } from '../core/store'
import { loadReference, type Reference } from '../core/reference'
import { makeTrace } from '../core/trace'
import type { Assists, DriveIndex, InputSource, LoadedTrack } from '../core/types'
import { createInput } from '../input'
import Picker from './Picker'
import Prep from './Prep'
import type { Driver } from './Run'
import { Trouble } from './Trouble'

// three.js comes with the drive itself, not with the menus.
const loadRun = () => import('./Run')
const Run = lazy(loadRun)

const TROUBLE: Record<DriveErrorKind, [string, string]> = {
  'no-data': ['No laps for this track', 'This track is not available. Pick another one.'],
  offline: ['No connection', 'The track could not be fetched. Check your connection and try again.'],
  'bad-data': ['This track would not open', 'Its data did not arrive in one piece. Try again, or pick another track.'],
}
const kindOf = (e: unknown): DriveErrorKind => (e instanceof DriveError ? e.kind : 'bad-data')

/** One input source for the whole visit: a pad found on the first screen is ready on the last. */
function useInput(settings: Settings) {
  const [input, setInput] = useState<InputSource | null>(null)
  const first = useRef(settings)
  useEffect(() => {
    const i = createInput(first.current)
    setInput(i)
    return () => i.dispose()
  }, [])
  return input
}

type Loaded = { id: string; index?: DriveIndex; track?: LoadedTrack; error?: DriveErrorKind }

export default function DrivePage() {
  const { raceId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const go = useNavigate()
  const [settings, setSettings] = useState(loadSettings)
  const input = useInput(settings)
  const [data, setData] = useState<Loaded | null>(null)
  const [tries, setTries] = useState(0)
  const [assists, setAssists] = useState<Assists>(() => parseAssists(params.get('assists')) ?? loadAssists())
  // A link that names a driver asks for that driver, this once; otherwise it is whatever was chosen last, yourself at first.
  const [chase, setChase] = useState<ChaseChoice>(() => {
    const asked = params.get('driver')?.toUpperCase()
    return asked === 'ME' ? { mode: 'best', driver: null } : asked ? { mode: 'driver', driver: asked } : loadChase()
  })
  const [run, setRun] = useState<{ start: Reference; driver: Driver | null; corner: string | null } | null>(null)
  const start = useRef<{ track: LoadedTrack; ready: Promise<Reference> } | null>(null)
  const drivers = useRef(new Map<string, Driver>())
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [runs, setRuns] = useState(0)

  useEffect(() => {
    const stop = new AbortController()
    setRun(null)
    setProblem(null)
    const wanted: Promise<Loaded> = raceId
      ? loadDriveTrack(raceId, stop.signal).then((track) => ({ id: raceId, track }))
      : loadDriveIndex(stop.signal).then((index) => ({ id: raceId, index }))
    wanted.then(
      (d) => { if (!stop.signal.aborted) setData(d) },
      (e: unknown) => {
        if (stop.signal.aborted) return
        console.warn(e)
        setData({ id: raceId, error: kindOf(e) })
      },
    )
    return () => stop.abort()
  }, [raceId, tries])

  const change = useCallback((s: Settings) => { setSettings(s); saveSettings(s) }, [])
  const here = data?.id === raceId ? data : null
  const track = here?.track

  const note = useCallback((next: Record<string, string | null>) => {
    setParams((p) => { for (const k of Object.keys(next)) { const v = next[k]; if (v == null) p.delete(k); else p.set(k, v) } return p }, { replace: true })
  }, [setParams])
  const pickAssists = useCallback((a: Assists) => { setAssists(a); saveAssists(a); note({ assists: assistsKey(a) }) }, [note])

  const pickChase = useCallback((mode: ChaseMode, driver: string | null) => {
    const c = { mode, driver }
    setChase(c)
    saveChase(c)
    setProblem(null)
    note({ driver: mode === 'driver' ? driver : null })
  }, [note])

  // Fetch the heavy part while the player is still choosing.
  const starting = useCallback((t: LoadedTrack) => {
    if (start.current?.track !== t) start.current = { track: t, ready: loadReference(t) }
    return start.current.ready
  }, [])
  useEffect(() => {
    if (!track) return
    void loadRun().catch(() => {})
    void starting(track)
  }, [track, starting])

  const loadDriver = useCallback(async (code: string): Promise<Driver> => {
    const key = `${raceId}:${code}`
    const kept = drivers.current.get(key)
    if (kept) return kept
    const g = await loadGhost(raceId, code)
    const d: Driver = { code, name: g.name, color: g.color, lap: g.lap, trace: makeTrace(g, track!.model.length) }
    drivers.current.set(key, d)
    return d
  }, [raceId, track])

  const drive = async (code: string, corner: string | null = null) => {
    if (!track || busy) return
    setBusy(true)
    setProblem(null)
    try {
      const [ref, driver] = await Promise.all([starting(track), chase.mode === 'driver' ? loadDriver(code) : null, loadRun()])
      if (chase.mode === 'driver') setChase({ mode: 'driver', driver: code })
      setRun({ start: ref, driver, corner })
    } catch (e) {
      console.warn(e)
      setProblem(chase.mode !== 'driver' ? 'The drive could not be fetched. Check your connection and try again.' : kindOf(e) === 'no-data' ? 'This lap is not available. Pick another driver, or chase your own best.' : 'That lap could not be fetched. Try again, or chase your own best.')
    }
    setBusy(false)
  }

  if (here?.error) {
    const [title, text] = TROUBLE[here.error]
    return <Trouble input={input} title={title} text={text} onRetry={here.error === 'no-data' ? undefined : () => { setData(null); setTries((n) => n + 1) }} onLeave={() => go(raceId ? '/drive' : '/races')} leave={raceId ? 'All tracks' : 'Back to the races'} />
  }
  if (!here || !input) return <Loading />
  if (here.index) return <Picker index={here.index} input={input} />
  if (run) {
    return (
      <Suspense fallback={<Loading />}>
        <Run key={runs} track={track!} input={input} start={run.start} mode={chase.mode} driver={run.driver} corner={run.corner} loadDriver={loadDriver} onChase={pickChase} assists={assists} settings={settings} onSettings={change} onAssists={pickAssists}
          onLeave={() => setRun(null)} onRetry={(corner, driver) => { setRun({ ...run, corner, driver }); setRuns((n) => n + 1) }} />
      </Suspense>
    )
  }
  return <Prep track={track!} input={input} mode={chase.mode} driver={chase.driver} assists={assists} settings={settings} onSettings={change} busy={busy} problem={problem} onChase={pickChase} onAssists={pickAssists} onDrive={drive} />
}

function Loading() {
  return (
    <main className="rp-root dr-trouble" aria-busy="true">
      <h1 className="rp-display">Warming the tyres</h1>
      <div className="dr-loadbar" role="progressbar" aria-label="Loading"><i /></div>
    </main>
  )
}
