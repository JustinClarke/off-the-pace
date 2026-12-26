// The way in and out of a duel. The race stays loaded and paused behind it, so leaving lands on the exact second.
import { useCallback, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Engine } from '../core/engine'
import type { ReplayClock } from '../core/types'
import type { Sync } from '../watch/sync'
import { opening, writePick } from './choose'

/** The player's own element. Not its Duel button: the race is paused on return, and Space would open the duel again. */
export const PLAYER = 'rp-player'

export function useDuel(engine: Engine, clock: ReplayClock, driver: string, view: string, sync: Sync | null) {
  const [params, setParams] = useSearchParams()
  const asked = params.has('duel')
  // Before the lights go out there is no lap to compare.
  const active = asked && clock.now() > 0
  const was = useRef(active)

  const enter = useCallback(() => {
    const t = clock.now()
    const pick = opening(engine, driver, t)
    if (!pick) return
    // The video carries on without us; "Back to my video" is there on return.
    sync?.leave()
    clock.pause()
    setParams((p) => {
      const q = writePick(new URLSearchParams(p), pick, driver)
      q.set('driver', driver)
      q.set('view', view)
      q.set('t', String(Math.round(t * 10) / 10))
      return q
    })
  }, [engine, clock, driver, view, sync, setParams])

  const leave = useCallback(() => setParams((p) => writePick(new URLSearchParams(p), null, driver), { replace: true }), [driver, setParams])

  useEffect(() => {
    if (asked && !active) leave()
  }, [asked, active, leave])

  useEffect(() => {
    // Also reached by the browser's Back button.
    if (was.current && !active) document.getElementById(PLAYER)?.focus({ preventScroll: true })
    if (active) { sync?.leave(); clock.pause() }
    was.current = active
  }, [active, clock, sync])

  useEffect(() => {
    if (active) return
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key.toLowerCase() !== 'd' || e.metaKey || e.ctrlKey || e.altKey || el.closest?.('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      enter()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [active, enter])

  return { active, enter, leave }
}
