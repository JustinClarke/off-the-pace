// Plays a journey: each step at its own speed and view, with a cut between steps that are far apart.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CameraView, Journey, JourneyStep, ReplayClock } from '../core/types'

export type JourneyMode = 'on' | 'left' | 'done'
export interface JourneyState { id: string; step: number; mode: JourneyMode }

interface Args {
  clock: ReplayClock
  journeys: Journey[]
  initial: string | null
  initialT: number | null
  onStep: (driver: string, view: CameraView) => void
  onStart: () => void
}

const CUT_MS = 340

export function useJourney({ clock, journeys, initial, initialT, onStep, onStart }: Args) {
  const [state, setState] = useState<JourneyState | null>(() => {
    const j = journeys.find((x) => x.id === initial)
    if (!j) return null
    if (initialT == null) return { id: j.id, step: 0, mode: 'on' }
    // A shared link rejoins the step that holds its time.
    const step = j.steps.findIndex((s) => initialT >= s.t - 0.5 && initialT <= s.tEnd)
    return step < 0 ? { id: j.id, step: 0, mode: 'left' } : { id: j.id, step, mode: 'on' }
  })
  const [cut, setCut] = useState<{ key: number; step: JourneyStep } | null>(null)
  const ref = useRef(state)
  const timer = useRef(0)
  const cutting = useRef(false)
  const cb = useRef({ onStep, onStart })
  useEffect(() => { cb.current = { onStep, onStart } })
  const put = useCallback((s: JourneyState | null) => { ref.current = s; setState(s) }, [])
  const byId = useMemo(() => new Map(journeys.map((j) => [j.id, j])), [journeys])
  // Journeys can change while one is playing (Studio). That must not start it again.
  const known = useRef(byId)
  useEffect(() => { known.current = byId }, [byId])

  const go = useCallback((id: string, step: number, hard = true) => {
    const s = known.current.get(id)?.steps[step]
    if (!s) return
    window.clearTimeout(timer.current)
    put({ id, step, mode: 'on' })
    cb.current.onStart()
    const land = () => {
      cutting.current = false
      cb.current.onStep(s.driver, s.view)
      clock.setSpeed(s.speed)
      if (hard) clock.seek(s.t)
      clock.play()
    }
    if (!hard || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return land()
    cutting.current = true
    clock.pause()
    setCut((c) => ({ key: (c?.key ?? 0) + 1, step: s }))
    timer.current = window.setTimeout(land, CUT_MS)
  }, [clock, put])

  useEffect(() => clock.onFrame((t) => {
    const st = ref.current
    if (!st || st.mode !== 'on' || cutting.current) return
    const steps = known.current.get(st.id)?.steps
    if (!steps?.[st.step]) return put(null)
    if (t < steps[st.step].tEnd) return
    const next = steps[st.step + 1]
    if (next) return go(st.id, st.step + 1, Math.abs(next.t - t) > 3)
    clock.pause()
    put({ ...st, mode: 'done' })
  }), [clock, go, put])

  // Its owner took the journey, or the step it was on, away. The next frame clears it.
  const lost = state != null && !byId.get(state.id)?.steps[state.step]

  // Opened by link: start at the first step.
  useEffect(() => {
    if (ref.current?.mode === 'on' && initialT == null) go(ref.current.id, 0)
  }, [go, initialT])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  return {
    state: lost ? null : state,
    cut,
    journey: state && !lost ? (byId.get(state.id) ?? null) : null,
    start: (id: string) => go(id, 0),
    goStep: (step: number) => ref.current && go(ref.current.id, step),
    rejoin: () => ref.current && go(ref.current.id, ref.current.step),
    leave: useCallback(() => { if (ref.current?.mode === 'on') put({ ...ref.current, mode: 'left' }) }, [put]),
    close: () => put(null),
    /** A jump by the viewer leaves the journey, unless it stays inside the step. */
    onUserSeek: useCallback((t: number) => {
      const st = ref.current
      if (!st || st.mode !== 'on') return
      const s = known.current.get(st.id)?.steps[st.step]
      if (!s || t < s.t - 1 || t > s.tEnd) put({ ...st, mode: 'left' })
    }, [put]),
  }
}
export type JourneyApi = ReturnType<typeof useJourney>
