// Breadcrumbs for the bar under the top bar: Home > pillar > page, built from nav/routes.ts and nav/pillars.ts.
// The last crumb is the current page and has no link.
import { routes } from './routes'
import { pillars } from './pillars'
import { fanPillar, fanRoute } from './fanCopy'

export interface Crumb {
  label: string
  /** Absent on the current page. */
  to?: string
}

function matches(pattern: string, pathname: string): boolean {
  const a = pattern.split('/')
  const b = pathname.split('/')
  return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i])
}

export function breadcrumbsFor(pathname: string, mode: 'fan' | 'engineer' = 'engineer'): Crumb[] {
  const fan = mode === 'fan'
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (path === '/') return [{ label: 'Home' }]
  const route = routes.find((r) => r.path === path) ?? routes.find((r) => r.path.includes(':') && matches(r.path, path))
  const pillar = pillars.find((p) => p.id === route?.pillar) ?? pillars.find((p) => p.path !== '/' && path.startsWith(p.path + '/'))
  const crumbs: Crumb[] = [{ label: 'Home', to: '/' }]
  const pillarLabel = pillar ? (fan ? fanPillar(pillar.id)?.label ?? pillar.label : pillar.label) : undefined
  if (pillar && pillar.path !== path) crumbs.push({ label: pillarLabel!, to: pillar.path })
  const isRoot = pillar && pillar.path === path
  const routeLabel = fan ? (isRoot ? pillarLabel : fanRoute(path)?.title) : undefined
  crumbs.push({ label: routeLabel ?? route?.label ?? pillar?.label ?? 'Page' })
  return crumbs
}
