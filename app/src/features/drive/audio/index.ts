// Engine, wind, tyres, kerbs, knocks and signals to the driver. Everything is synthesised (synth.js): no recordings.
//
// start() from a click or key press; again after suspend() if you like, though update() also wakes it. suspend() on pause.
import type { Cue, DriveAudio } from '../core/types'
import { buildGraph, isCoach, type Graph } from './graph'

const DEFAULT_VOLUME = 0.6
const FADE_S = 0.05
/** The sound card takes a moment to wake. A signal given meanwhile still plays if it is no later than this. */
const LATE_MS = 200

export function createAudio(): DriveAudio {
  let ctx: AudioContext | null = null
  let graph: Graph | null = null
  let ready: Promise<void> | null = null
  let volume = DEFAULT_VOLUME
  let wanted = false
  let disposed = false
  let sleep: ReturnType<typeof setTimeout> | undefined

  let owed: Cue | null = null
  let owedAt = 0

  // Between straight and square, so the middle of the slider sounds like the middle. The limiter in the synth keeps peaks under 0.98
  // before this.
  const level = () => volume ** 1.4
  function fade(to: number) {
    if (!ctx || !graph) return
    const g = graph.out.gain, t = ctx.currentTime
    g.cancelScheduledValues(t)
    g.setTargetAtTime(to, t, FADE_S / 4)
  }

  function wake() {
    clearTimeout(sleep)
    if (!ctx || disposed) return
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    fade(level())
  }

  function settle() {
    if (owed && wanted && graph && ctx?.state === 'running' && performance.now() - owedAt < LATE_MS) graph.cue(owed)
    owed = null
  }

  async function open() {
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' })
      ctx.onstatechange = () => { if (ctx?.state === 'running' && graph) settle() }
      // Ask at once, inside the click: after an await the browser may no longer count it as one.
      ctx.resume().catch(() => {})
      const g = await buildGraph(ctx)
      if (disposed) { g.dispose(); return }
      graph = g
      g.out.gain.value = 0
      g.out.connect(ctx.destination)
      if (wanted) { wake(); if (ctx.state === 'running') settle() }
      else ctx.suspend().catch(() => {})
    } catch (e) {
      // No worklet or no sound card: the game plays on in silence.
      if (!disposed) console.warn('Sound is not available', e)
      ctx?.close().catch(() => {})
      ctx = graph = null
    }
  }

  return {
    start() {
      if (disposed) return Promise.resolve()
      wanted = true
      if (!ready) ready = open()
      else wake()
      return ready
    },
    update(car, dt) {
      if (!graph || disposed) return
      if (!wanted) { wanted = true; wake() }
      graph.update(car, dt)
    },
    cue(c) {
      if (!wanted || disposed) return
      // Never posted to a stopped context: it would keep the signal and play it when it wakes.
      if (graph && ctx?.state === 'running') graph.cue(c)
      // The coach's are never owed: late advice is worse than none.
      else if (!isCoach(c)) { owed = c; owedAt = performance.now() }
    },
    setVolume(v) {
      volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : volume
      if (wanted) fade(level())
    },
    suspend() {
      if (!wanted || disposed) return
      wanted = false
      owed = null
      if (!ctx || !graph) return
      graph.hush()
      fade(0)
      clearTimeout(sleep)
      // After the fade, so it does not end in a click.
      sleep = setTimeout(() => { if (!wanted && ctx?.state === 'running') ctx.suspend().catch(() => {}) }, FADE_S * 2000)
    },
    dispose() {
      if (disposed) return
      disposed = true
      wanted = false
      clearTimeout(sleep)
      graph?.dispose()
      graph = null
      ctx?.close().catch(() => {})
      ctx = null
    },
  }
}
