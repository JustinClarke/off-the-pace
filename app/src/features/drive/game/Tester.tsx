// The controller test over a menu. The menu under it must be switched off (useMenu's `active`) while this is open: this reads
// the page's own input instead, so nothing pressed here waits in a queue and reaches the menu afterwards.
// Every button can be tried, so only Options (or Esc) closes it.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { InputSettings, InputSource } from '../core/types'

const PadTester = lazy(() => import('../input/PadTester'))

export function Tester({ input, settings, onClose }: { input: InputSource; settings: InputSettings; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.focus()
    input.takeActions()
    let id = 0
    const tick = () => {
      if (input.takeActions().includes('pause')) { onClose(); return }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [input, onClose])
  const family = input.device().family
  return (
    <div className="dr-tester" role="dialog" aria-modal="true" aria-label="Controller test" ref={box} tabIndex={-1}>
      <Suspense fallback={null}><PadTester onClose={onClose} settings={settings} /></Suspense>
      <p>{family === 'xbox' ? 'Menu' : 'Options'} on the controller, or Esc, goes back.</p>
    </div>
  )
}

/** Open or shut, and the focus back where it was. */
export function useTester() {
  const [open, setOpen] = useState(false)
  const from = useRef<HTMLElement | null>(null)
  const show = useCallback(() => { from.current = document.activeElement as HTMLElement | null; setOpen(true) }, [])
  const close = useCallback(() => { setOpen(false); from.current?.focus({ preventScroll: true }) }, [])
  return { open, show, close }
}
