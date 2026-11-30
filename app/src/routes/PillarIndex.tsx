// STATUS: done | Reusable pillar index lists child routes for current pillar from nav/routes.ts; re-used by every pillar index.tsx.
// Fan mode: a grid of cards (fan title, hook, mini-viz or pillar icon), in the same card style as the Fan home.
// Engineer mode: the plain list plus each route's technical description.
import type { ComponentType } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { routes } from '../nav/routes'
import { pillars } from '../nav/pillars'
import { fanPillar, fanRoute } from '../nav/fanCopy'
import { pageMeta } from '../nav/seo'
import { useEffectiveMode } from '../state/viewMode'
import PillarIcon from '../ui/layout/PillarIcon'
import FanCard from './home/FanCard'
import RaceControlViz from './home/RaceControlViz'
import {
  GhostCarViz, SurvivalViz, WaterfallViz, PitGanttViz, QuantileFanViz, BlindTestViz, MetricsViz,
  DegTimelineViz, MatrixViz, RankedBarsViz, AffinityViz, WetViz, CornerPhaseViz, AirMapViz, EraRatingsViz, ScatterViz,
} from './home/tileViz'

/** Mini visuals (reused from the home tiles) for the routes where one fits. Others fall back to the pillar icon. */
const VIZ: Record<string, ComponentType> = {
  '/ghost-car/standings': GhostCarViz,
  '/ghost-car/championship': GhostCarViz,
  '/ghost-car/hidden': ScatterViz,
  '/lap-decomposition/waterfall': WaterfallViz,
  '/tyre-strategy/survival': SurvivalViz,
  '/tyre-strategy/degradation': DegTimelineViz,
  '/tyre-strategy/pit-gantt': PitGanttViz,
  '/aero/lap-map': AirMapViz,
  '/drivers/ratings-timeline': EraRatingsViz,
  '/drivers/circuit-affinity': AffinityViz,
  '/drivers/wet-race': WetViz,
  '/drivers/corner-skill': CornerPhaseViz,
  '/constructors/structural': RankedBarsViz,
  '/constructors/circuits': MatrixViz,
  '/ml/simulator': QuantileFanViz,
  '/ml/blind-test': BlindTestViz,
  '/ml/metrics': MetricsViz,
  '/race-craft/race-control': RaceControlViz,
}

export default function PillarIndex() {
  const { pathname } = useLocation()
  const mode = useEffectiveMode(pathname)
  const fan = mode === 'fan'
  const pillar = pillars.find(p => p.path === pathname)
  const pillarFan = pillar ? fanPillar(pillar.id) : undefined
  const children = routes.filter(
    r =>
      r.shipped !== false &&
      r.path.startsWith(pathname + '/') &&
      r.path.split('/').length === pathname.split('/').length + 1,
  )

  return (
    <div className={`${fan ? 'max-w-5xl pb-24 sm:pb-24' : 'max-w-3xl'} mx-auto px-4 py-8 sm:px-6 sm:py-10`}>
      {pillar && (
        <header className="mb-8">
          {fan ? (
            <>
              <p className="mb-2 flex items-center gap-2 font-mono text-[12px] uppercase tracking-widest text-accent">
                <PillarIcon id={pillar.id} />
                {pillarFan?.label ?? pillar.label}
              </p>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{pillarFan?.title ?? pillar.label}</h1>
              <p className="mt-2 max-w-2xl text-base leading-relaxed text-muted">{pillarFan?.hook ?? pillar.description}</p>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 mb-2">
                <span className="text-3xl">{pillar.icon}</span>
                <h1 className="text-2xl font-bold tracking-tight">{pillar.label}</h1>
              </div>
              <p className="text-muted">{pillar.description}</p>
            </>
          )}
        </header>
      )}
      {children.length > 0 && fan && (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {children.map(route => {
            const copy = fanRoute(route.path)
            return (
              <li key={route.path}>
                <FanCard
                  to={route.path}
                  title={copy?.title ?? route.label}
                  hook={copy?.hook}
                  Viz={VIZ[route.path]}
                  fallback={<span className="scale-[2.2]"><PillarIcon id={route.pillar} /></span>}
                  as="h2"
                />
              </li>
            )
          })}
        </ul>
      )}
      {children.length > 0 && !fan && (
        <ul className="space-y-2">
          {children.map(route => {
            const desc = pageMeta[route.path]?.description
            return (
              <li key={route.path}>
                <Link
                  to={route.path}
                  className="flex items-center justify-between gap-3 p-4 rounded-lg border border-border bg-surface hover:border-[rgb(var(--color-accent))] transition-colors group"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium group-hover:text-accent transition-colors">{route.label}</span>
                    {desc && <span className="mt-0.5 block text-xs text-muted">{desc}</span>}
                  </span>
                  <span className="text-muted text-xs">→</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
