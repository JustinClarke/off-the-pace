// /races/:raceId/watch. Loads one race, then hands over to the player.
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import '../core/theme.css'
import './watch.css'
import { loadNotes } from '../core/content'
import { createEngine, type Engine } from '../core/engine'
import { seasonOf } from '../core/format'
import { loadRace, ReplayError, type ReplayErrorKind } from '../core/loader'
import type { RaceNotes } from '../core/types'
import { Player } from './Player'

const MESSAGES: Record<ReplayErrorKind, { title: string; text: string; retry: boolean }> = {
  'not-found': { title: 'No replay for this race', text: 'This race is not available. Pick another one from the list.', retry: false },
  offline: { title: 'You seem to be offline', text: 'The race could not be fetched. Check your connection and try again.', retry: true },
  'bad-data': { title: 'This race would not open', text: 'Its data did not arrive in one piece. Try again, or pick another race.', retry: true },
}

export default function WatchPage() {
  const { raceId = '' } = useParams()
  const [params] = useSearchParams()
  const [state, setState] = useState<{ raceId: string; engine?: Engine; notes?: RaceNotes | null; error?: ReplayErrorKind } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => { setState(null); setAttempt((n) => n + 1) }, [])

  useEffect(() => {
    const stop = new AbortController()
    Promise.all([loadRace(raceId, stop.signal), loadNotes(raceId)]).then(
      ([{ race, positions }, notes]) => {
        if (stop.signal.aborted) return
        const engine = createEngine(race, positions)
        // The chosen car's data first; it is fetched while the page draws.
        const want = params.get('driver')
        if (want && race.drivers.some((d) => d.code === want && d.hasTelemetry)) engine.loadCar(want).catch(() => {})
        setState({ raceId, engine, notes })
      },
      (e: unknown) => {
        if (stop.signal.aborted) return
        setState({ raceId, error: e instanceof ReplayError ? e.kind : 'bad-data' })
      },
    )
    return () => stop.abort()
    // The driver in the address only matters for the first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceId, attempt])

  useEffect(() => {
    const race = state?.engine?.race
    if (race) document.title = `${race.name} ${race.season} replay`
  }, [state])

  const here = state?.raceId === raceId ? state : null
  if (here?.engine) return <Player key={raceId} engine={here.engine} notes={here.notes ?? null} />
  if (here?.error) {
    const m = MESSAGES[here.error]
    return (
      <main className="rp-root rp-gate" role="alert">
        <h1 className="rp-display">{m.title}</h1>
        <p>{m.text}</p>
        <div className="rp-card-row">
          {m.retry && <button type="button" className="rp-btn rp-solid" onClick={retry}>Try again</button>}
          <Link className="rp-btn rp-line" to="/races">All races</Link>
        </div>
      </main>
    )
  }
  return (
    <main className="rp-root rp-gate" aria-busy="true">
      <span className="rp-label">{/^\d{4}_/.test(raceId) ? `Season ${seasonOf(raceId)}` : 'Race replay'}</span>
      <h1 className="rp-display">Rolling to the grid</h1>
      <div className="rp-loadbar" role="progressbar" aria-label="Loading the race"><i /></div>
    </main>
  )
}
