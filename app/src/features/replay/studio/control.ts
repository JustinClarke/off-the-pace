// How the panel drives the player. It uses the player's own callbacks when they are passed in. Without them it presses the
// player's own keys and buttons, so the player's rules (sync, address bar, camera) still apply.
import type { CameraView, ReplayClock } from '../core/types'

export interface PlayerHooks {
  /** Seek as the viewer would: leaves the matched video. */
  onSeek?: (t: number) => void
  onDriver?: (code: string) => void
  onView?: (v: CameraView) => void
  view?: CameraView
}

const KEY: Record<CameraView, string> = { onboard: '1', chase: '2', heli: '3', map: '4' }
const player = () => document.querySelector<HTMLElement>('.rp-watch')
export const press = (key: string, shiftKey = false) => window.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }))

export const isMatched = () => player()?.querySelector<HTMLElement>('.rp-syncbtn')?.dataset.state === 'locked'

export function createControl(clock: ReplayClock, h: PlayerHooks) {
  const view = (): CameraView => {
    const v = h.view ?? player()?.dataset.view
    return v && v in KEY ? (v as CameraView) : 'onboard'
  }
  /** The player lets go of a matched video only on its own seek, so make one first. */
  const leaveVideo = () => { if (isMatched()) press('ArrowLeft') }
  return {
    view,
    leaveVideo,
    seek(t: number) {
      if (h.onSeek) return h.onSeek(t)
      leaveVideo()
      clock.seek(t)
    },
    setView(v: CameraView) {
      if (h.onView) h.onView(v)
      else if (view() !== v) press(KEY[v])
    },
    setDriver(code: string) {
      if (h.onDriver) return h.onDriver(code)
      for (const b of player()?.querySelectorAll<HTMLButtonElement>('.rp-side .rp-row') ?? []) {
        if (b.querySelector('b')?.textContent === code) return b.click()
      }
    },
  }
}
export type Control = ReturnType<typeof createControl>
