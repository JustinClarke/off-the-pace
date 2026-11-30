// Bar under the TopBar: where you are (Home > pillar > page). Shown on every route except home.
import { Link, useLocation } from 'react-router-dom'
import { breadcrumbsFor } from '../../nav/breadcrumbs'
import { useEffectiveMode } from '../../state/viewMode'
import FavouriteDriverPicker from './FavouriteDriverPicker'

export default function BreadcrumbBar() {
  const { pathname } = useLocation()
  const mode = useEffectiveMode(pathname)
  if (pathname === '/') return null
  const crumbs = breadcrumbsFor(pathname, mode)

  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-2 border-b border-border bg-surface/60 px-4 sm:px-6">
      <ol className="flex h-9 min-w-0 flex-1 items-center gap-1.5 text-[12px]">
        {crumbs.map((c, i) => (
          // Fan titles are long questions: keep parent crumbs whole so only the current page truncates.
          <li key={i} className={`flex min-w-0 items-center gap-1.5${mode === 'fan' && c.to ? ' shrink-0' : ''}`}>
            {i > 0 && (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden className="shrink-0 text-muted/50">
                <path d="M4.5 2.5L8 6l-3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            {c.to ? (
              <Link to={c.to} className="shrink-0 text-muted transition-colors hover:text-[rgb(var(--color-text))]">
                {c.label}
              </Link>
            ) : (
              <span aria-current="page" className="truncate font-medium text-[rgb(var(--color-text))]">
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
      <FavouriteDriverPicker />
    </nav>
  )
}
