// Playback clock. Anchored to wall time, so it never drifts from the video it is synced to, even in a background tab.
import type { ReplayClock } from './types'

interface ClockOptions {
  tStart: number
  tEnd: number
  t?: number
  speed?: number
  /** Milliseconds. Injected by tests. */
  wallNow?: () => number
  raf?: (fn: () => void) => number
  caf?: (id: number) => void
}

export interface OwnedClock extends ReplayClock {
  readonly tStart: number
  readonly tEnd: number
  dispose(): void
}

export function createClock(o: ClockOptions): OwnedClock {
  const wall = o.wallNow ?? (() => performance.now())
  const raf = o.raf ?? ((fn) => requestAnimationFrame(fn))
  const caf = o.caf ?? ((id) => cancelAnimationFrame(id))
  const clamp = (t: number) => (Number.isFinite(t) ? Math.min(o.tEnd, Math.max(o.tStart, t)) : o.tStart)

  let baseT = clamp(o.t ?? o.tStart)
  let baseWall = wall()
  let playing = false
  let speed = o.speed ?? 1
  let frame = 0
  let dispatching = false
  let again = false
  const frameFns = new Set<(t: number) => void>()
  const changeFns = new Set<() => void>()

  const now = () => (playing ? clamp(baseT + ((wall() - baseWall) / 1000) * speed) : baseT)
  const rebase = () => {
    baseT = now()
    baseWall = wall()
  }
  const changed = () => [...changeFns].forEach((fn) => fn())

  // Every subscriber sees the same t in one frame. A seek from inside a frame runs one more pass, not a nested one.
  const emit = () => {
    if (dispatching) {
      again = true
      return
    }
    dispatching = true
    try {
      let guard = 0
      do {
        again = false
        const t = now()
        for (const fn of [...frameFns]) if (frameFns.has(fn)) fn(t)
      } while (again && ++guard < 3)
    } finally {
      dispatching = false
      again = false
    }
  }

  const tick = () => {
    frame = 0
    if (playing && now() >= o.tEnd) {
      rebase()
      playing = false
      changed()
    }
    // Schedule first: one subscriber throwing must not stop the clock.
    if (frameFns.size) frame = raf(tick)
    emit()
  }

  return {
    tStart: o.tStart,
    tEnd: o.tEnd,
    now,
    playing: () => playing,
    speed: () => speed,
    play() {
      if (playing || baseT >= o.tEnd) return
      baseWall = wall()
      playing = true
      changed()
    },
    pause() {
      if (!playing) return
      rebase()
      playing = false
      changed()
    },
    seek(t) {
      baseT = clamp(t)
      baseWall = wall()
      changed()
      emit()
    },
    setSpeed(x) {
      if (!(x > 0) || x === speed) return
      rebase()
      speed = x
      changed()
    },
    onFrame(fn) {
      frameFns.add(fn)
      if (!frame) frame = raf(tick)
      return () => {
        frameFns.delete(fn)
        if (!frameFns.size && frame) {
          caf(frame)
          frame = 0
        }
      }
    },
    onChange(fn) {
      changeFns.add(fn)
      return () => void changeFns.delete(fn)
    },
    dispose() {
      if (frame) caf(frame)
      frame = 0
      playing = false
      frameFns.clear()
      changeFns.clear()
    },
  }
}
