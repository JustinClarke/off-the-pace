// Menus from the pad and the keyboard alike: actions move the focus to the nearest control in that direction.
import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from 'react'
import type { Action, InputDevice, InputSource } from '../core/types'

type Dir = 'up' | 'down' | 'left' | 'right'
export interface Box { left: number; right: number; top: number; bottom: number }

/** Index of the box to go to from `from`, or -1. Straight ahead beats close by. */
export function nearest(from: Box, boxes: readonly Box[], dir: Dir): number {
  let best = -1
  let score = Infinity
  boxes.forEach((b, i) => {
    const across = dir === 'left' || dir === 'right'
    const ahead = dir === 'right' ? b.left - from.right : dir === 'left' ? from.left - b.right : dir === 'down' ? b.top - from.bottom : from.top - b.bottom
    if (ahead < -4) return
    const aside = across ? Math.max(0, b.top - from.bottom, from.top - b.bottom) : Math.max(0, b.left - from.right, from.left - b.right)
    const off = across ? Math.abs(b.top + b.bottom - from.top - from.bottom) / 2 : Math.abs(b.left - from.left)
    const d = Math.max(0, ahead) + aside * 3 + off * 0.12
    if (d < score) { score = d; best = i }
  })
  return best
}

const items = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-nav]:not(:disabled)')].filter((e) => e.offsetParent !== null)

function nudge(e: HTMLInputElement, by: number) {
  const step = Number(e.step) || 1
  const v = Math.min(Number(e.max), Math.max(Number(e.min), Number(e.value) + by * step))
  // Through the browser's own setter, so React hears about it.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, String(v))
  e.dispatchEvent(new Event('input', { bubbles: true }))
}

export function useMenu(root: RefObject<HTMLElement | null>, input: InputSource | null, on: { back?: () => void; action?: (a: Action) => void }, active = true) {
  const cb = useRef(on)
  useEffect(() => { cb.current = on })

  useEffect(() => {
    if (!active || !input) return
    const first = () => root.current && (root.current.querySelector<HTMLElement>('[data-first]') ?? items(root.current)[0])
    if (!root.current?.contains(document.activeElement)) first()?.focus({ preventScroll: true })
    input.takeActions() // what was pressed before this menu opened is not meant for it
    let id = 0
    const tick = () => {
      id = requestAnimationFrame(tick)
      for (const a of input.takeActions()) {
        const box = root.current
        if (!box) return
        const at = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement : null
        if (a === 'up' || a === 'down' || a === 'left' || a === 'right') {
          if (at instanceof HTMLInputElement && at.type === 'range' && (a === 'left' || a === 'right')) { nudge(at, a === 'right' ? 1 : -1); continue }
          if (!at) { first()?.focus(); continue }
          const all = items(box).filter((e) => e !== at)
          const to = all[nearest(at.getBoundingClientRect(), all.map((e) => e.getBoundingClientRect()), a)]
          to?.focus({ preventScroll: true })
          to?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        } else if (a === 'confirm') (at ?? first())?.click()
        else if (a === 'back' || a === 'pause') cb.current.back?.()
        else cb.current.action?.(a)
        // A press may have closed this menu.
        if (!root.current) return
      }
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [active, input, root])
}

/** The pad or keyboard in use, for naming its buttons. */
export function useDevice(input: InputSource): InputDevice {
  return useSyncExternalStore(useCallback((fn: () => void) => input.onDevice(fn), [input]), () => input.device())
}
