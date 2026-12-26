// The story beside the stage: a journey if one is running, else the latest moment and the ones before it.
import { useEffect, useRef } from 'react'
import type { Engine } from '../core/engine'
import { fmtClock, surname } from '../core/format'
import { startOf } from '../core/start'
import type { DriverInfo, Journey, JourneyStep, Moment, ReplayClock } from '../core/types'
import { Icon } from './icons'
import { revealT, useLive, usePast, type LiveStore } from './live'
import type { JourneyApi } from './useJourney'

const lapText = (engine: Engine, m: Moment) => (m.t < 0 ? startOf(engine.race).place : m.lap == null ? fmtClock(m.t) : `Lap ${m.lap}`)

/** Seconds until the race starts. */
export function Countdown({ clock }: { clock: ReplayClock }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const write = (t: number) => {
      const text = String(Math.max(0, Math.ceil(-t)))
      if (ref.current && ref.current.textContent !== text) ref.current.textContent = text
    }
    write(clock.now())
    return clock.onFrame(write)
  }, [clock])
  return <span ref={ref} className="rp-mono" />
}

/** The caption tells what happens, so until it has happened the words only say who to watch. */
export function CaptionText({ engine, clock, step }: { engine: Engine; clock: ReplayClock; step: JourneyStep }) {
  const m = step.momentId ? engine.race.moments.find((x) => x.id === step.momentId) : undefined
  const begun = usePast(clock, m?.t ?? -Infinity)
  const done = usePast(clock, m ? revealT(engine, m) : -Infinity)
  return <>{done || !m ? step.caption : begun ? `${m.title}.` : `${stepPlace(engine, step)}. ${stepWatch(engine, step)}.`}</>
}
export const stepPlace = (engine: Engine, step: JourneyStep) => (step.t < 0 ? startOf(engine.race).title : `Lap ${engine.raceLapAt(step.t)}`)
export function stepWatch(engine: Engine, step: JourneyStep): string {
  const m = step.momentId ? engine.race.moments.find((x) => x.id === step.momentId) : undefined
  const who = (m?.drivers.length ? m.drivers : [step.driver]).slice(0, 2).map((c) => surname(engine.race.drivers.find((d) => d.code === c)?.name ?? c))
  return `Watch ${who.join(' and ')}`
}

/** The newest moment. Its text waits until it is no longer the future. */
function MomentCard({ engine, clock, m, onMoment }: { engine: Engine; clock: ReplayClock; m: Moment; onMoment: (m: Moment) => void }) {
  const done = usePast(clock, revealT(engine, m))
  return (
    <button type="button" className="rp-card rp-story" onClick={() => onMoment(m)} title="Watch this again">
      <span className="rp-label">{lapText(engine, m)}{m.origin === 'curated' && <em>Note</em>}</span>
      <b>{m.title}</b>
      {m.body && done && <p>{m.body}</p>}
    </button>
  )
}

export function JourneyCard({ api, engine, clock }: { api: JourneyApi; engine: Engine; clock: ReplayClock }) {
  const { journey: j, state } = api
  if (!j || !state) return null
  const step = j.steps[state.step]
  if (state.mode === 'left') {
    return (
      <div className="rp-card rp-journey rp-left">
        <span className="rp-label">Journey paused</span>
        <b>{j.title}</b>
        <div className="rp-card-row">
          <button type="button" className="rp-btn rp-solid" onClick={api.rejoin}>Rejoin</button>
          <button type="button" className="rp-btn" onClick={api.close}>Close</button>
        </div>
      </div>
    )
  }
  return (
    <div className="rp-card rp-journey">
      <span className="rp-label rp-accent">{j.title}</span>
      <div className="rp-steps" role="img" aria-label={`Step ${state.step + 1} of ${j.steps.length}`}>
        {j.steps.map((_, i) => <i key={i} className={i < state.step || state.mode === 'done' ? 'rp-done' : i === state.step ? 'rp-now' : ''} />)}
      </div>
      <p className="rp-caption" key={state.step} aria-live="polite"><CaptionText engine={engine} clock={clock} step={step} /></p>
      {state.mode === 'done' && <p className="rp-card-end">End of the journey. Press play to watch on from here.</p>}
      <div className="rp-card-row">
        <button type="button" className="rp-btn rp-line" onClick={() => api.goStep(state.step - 1)} disabled={state.step === 0} aria-label="Previous step"><Icon name="back" /></button>
        <button type="button" className="rp-btn rp-line" onClick={() => api.goStep(state.step + 1)} disabled={state.step === j.steps.length - 1} aria-label="Next step"><Icon name="next" /></button>
        <span className="rp-mono rp-count">{state.step + 1} of {j.steps.length}</span>
        <button type="button" className="rp-btn" onClick={state.mode === 'done' ? api.close : api.leave}>{state.mode === 'done' ? 'Close' : 'Leave'}</button>
      </div>
    </div>
  )
}

export function StoryList({ engine, clock, live, moments, info, onMoment, max = 5 }: {
  engine: Engine; clock: ReplayClock; live: LiveStore; moments: Moment[]; info: DriverInfo; onMoment: (m: Moment) => void; max?: number
}) {
  const snap = useLive(live)
  const seen = moments.slice(0, snap.seen).reverse()
  const [first, ...rest] = seen
  if (!first) {
    const start = startOf(engine.race)
    const who = surname(info.name)
    return (
      <div className="rp-card rp-story">
        <span className="rp-label">{start.waiting}</span>
        <b>{!info.hasTelemetry ? `No data for ${who} in this race` : info.grid ? `${who} starts P${info.grid}` : info.grid === 0 ? `${who} starts from the pit lane` : `You are riding with ${who}`}</b>
        <p>{engine.race.scheduledLaps} laps of {engine.race.circuit}. {start.countdown} <Countdown clock={clock} /> s.</p>
      </div>
    )
  }
  return (
    <>
      <MomentCard key={first.id} engine={engine} clock={clock} m={first} onMoment={onMoment} />
      {rest.length > 0 && (
        <div className="rp-log">
          <span className="rp-label">Earlier</span>
          <ul>
            {rest.slice(0, max).map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => onMoment(m)}><span className="rp-mono">{m.t < 0 ? startOf(engine.race).place : m.lap == null ? '' : `L${m.lap}`}</span><span>{m.title}</span></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

const KIND: Record<Journey['kind'], string> = { driver: 'One driver', battle: 'A battle', strategy: 'Strategy', story: 'The story' }

export function JourneyMenu({ journeys, active, onStart }: { journeys: Journey[]; active: string | null; onStart: (id: string) => void }) {
  if (!journeys.length) return <p className="rp-empty">No journeys for this race yet.</p>
  return (
    <ul className="rp-jmenu">
      {journeys.map((j) => (
        <li key={j.id}>
          <button type="button" onClick={() => onStart(j.id)} aria-current={active === j.id || undefined}>
            <span className="rp-label">{KIND[j.kind]}, {j.steps.length} stops</span>
            <b>{j.title}</b>
            <span>{j.hook}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
