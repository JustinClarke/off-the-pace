// Keeps the replay in step with a video on another screen. It remembers where the video is even while the viewer looks elsewhere.
import type { ReplayClock } from '../core/types'

export type SyncState = 'off' | 'locked' | 'away'

export interface Sync {
  state(): SyncState
  /** The video shows race time t right now. */
  start(t: number): void
  /** Move the replay by d seconds against the video. */
  nudge(d: number): void
  /** The viewer jumped or changed speed: the video carries on without them. */
  leave(): void
  /** Back to where the video is. */
  back(): void
  stop(): void
  videoT(): number
  dispose(): void
}

export function createSync(clock: ReplayClock, onState: (s: SyncState) => void, wall: () => number = () => performance.now()): Sync {
  let state: SyncState = 'off'
  let at = 0
  let since = 0
  let running = false
  const videoT = () => (running ? at + (wall() - since) / 1000 : at)
  const anchor = (t: number, run: boolean) => {
    at = t
    since = wall()
    running = run
  }
  const set = (s: SyncState) => {
    if (s !== state) onState((state = s))
  }
  // Locked, a pause here means the video is paused too.
  const off = clock.onChange(() => {
    if (state === 'locked' && clock.playing() !== running) anchor(clock.now(), clock.playing())
  })
  return {
    state: () => state,
    videoT,
    start(t) {
      state = 'off'
      clock.setSpeed(1)
      clock.seek(t)
      clock.play()
      anchor(t, true)
      set('locked')
    },
    nudge(d) {
      if (state === 'off') return
      anchor(videoT() + d, running)
      if (state === 'locked') clock.seek(videoT())
    },
    leave() {
      if (state === 'locked') set('away')
    },
    back() {
      if (state !== 'away') return
      const t = videoT()
      const run = running
      clock.setSpeed(1)
      clock.seek(t)
      run ? clock.play() : clock.pause()
      set('locked')
    },
    stop: () => set('off'),
    dispose: off,
  }
}
