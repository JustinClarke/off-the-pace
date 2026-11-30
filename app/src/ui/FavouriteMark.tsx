// Small gold star marking "your driver" (colour token lives in ./favourite).
import { FAVOURITE_COLOR } from './favourite'

/** Small star marker; renders nothing unless `show`. */
export function FavouriteMark({ show, className = '' }: { show: boolean; className?: string }) {
  if (!show) return null
  return (
    <svg
      width="11" height="11" viewBox="0 0 24 24" aria-label="Your driver" role="img"
      className={`inline-block shrink-0 ${className}`} style={{ color: FAVOURITE_COLOR }}
    >
      <path fill="currentColor" d="M12 2.5l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17.4 5.9 20.9l1.5-6.8L2.2 9.5l6.9-.7z" />
    </svg>
  )
}
