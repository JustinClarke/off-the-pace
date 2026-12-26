// Page-level effects shared by the race browser and the lobby.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/** The app shell scrolls <main>, not the window. */
const scroller = (el: HTMLElement | null) => el?.closest('main') ?? null

/** New pages open at the top; Back returns to where you were. `ready` = the page has its full height. */
export function usePageScroll(root: RefObject<HTMLElement | null>, ready: boolean): void {
  const { key, pathname } = useLocation()
  const back = useNavigationType() === 'POP'
  const done = useRef<string | null>(null)
  useLayoutEffect(() => {
    const main = scroller(root.current)
    if (!main || done.current === pathname) return
    const slot = `rp-scroll:${key}`
    if (!back) main.scrollTop = 0
    if (!ready) return
    done.current = pathname
    if (back) {
      let y = 0
      try { y = Number(sessionStorage.getItem(slot)) || 0 } catch { /* no storage */ }
      main.scrollTop = y
    }
  }, [root, ready, key, pathname, back])
  useEffect(() => {
    const main = scroller(root.current)
    if (!main) return
    const slot = `rp-scroll:${key}`
    const save = () => { try { sessionStorage.setItem(slot, String(main.scrollTop)) } catch { /* no storage */ } }
    main.addEventListener('scroll', save, { passive: true })
    return () => main.removeEventListener('scroll', save)
  }, [root, key])
}

/** The app root sets a generic title after child effects run, so ours waits a tick. */
export function useTitle(title: string): void {
  useEffect(() => {
    const id = setTimeout(() => { document.title = `${title} · Off The Pace` }, 0)
    return () => clearTimeout(id)
  }, [title])
}
