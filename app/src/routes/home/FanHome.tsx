// Fan home: a plain hero with the headline numbers, four "Start here" questions, then the other pages grouped the
// way the Fan sidebar groups them. It scrolls naturally (no one-screen squeeze) and takes every title and hook from
// nav/fanCopy so the home cards and the pages agree. Engineer view keeps its own layout in ./index.tsx.
import type { ComponentType } from 'react'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { APP_CONFIG } from '../../config'
import type { DataManifest } from '../../data/manifest'
import { FAN_GROUPS, fanPillar, fanRoute, type FanGroup } from '../../nav/fanCopy'
import { pillars } from '../../nav/pillars'
import StatTiles from '../../ui/fan/StatTiles'
import FanCard from './FanCard'
import HeroTrace from './HeroTrace'
import RaceControlViz from './RaceControlViz'
import { fanHomeStats, fanModelLine } from './fanStats'
import {
  GhostCarViz, SurvivalViz, WaterfallViz, PitGanttViz, QuantileFanViz, DegTimelineViz, MatrixViz,
  RankedBarsViz, AffinityViz, WetViz, CornerPhaseViz, AirMapViz, EraRatingsViz,
} from './tileViz'

interface Tile {
  to: string
  Viz: ComponentType
}

const START_HERE: Tile[] = [
  { to: '/drivers/wet-race', Viz: WetViz },
  { to: '/ghost-car/standings', Viz: GhostCarViz },
  { to: '/tyre-strategy/survival', Viz: SurvivalViz },
  { to: '/race-craft/race-control', Viz: RaceControlViz },
]

/** Cards per Fan sidebar group; the group order and headings come from FAN_GROUPS. */
const GROUP_TILES: Partial<Record<FanGroup['id'], Tile[]>> = {
  drivers: [
    { to: '/drivers/circuit-affinity', Viz: AffinityViz },
    { to: '/drivers/corner-skill', Viz: CornerPhaseViz },
    { to: '/drivers/ratings-timeline', Viz: EraRatingsViz },
  ],
  teams: [
    { to: '/constructors/structural', Viz: RankedBarsViz },
    { to: '/constructors/circuits', Viz: MatrixViz },
    { to: '/ghost-car/championship', Viz: GhostCarViz },
  ],
  race: [
    { to: '/tyre-strategy/degradation', Viz: DegTimelineViz },
    { to: '/tyre-strategy/pit-gantt', Viz: PitGanttViz },
    { to: '/aero/lap-map', Viz: AirMapViz },
  ],
}

const HOOD_TILES: Tile[] = [
  { to: '/lap-decomposition/waterfall', Viz: WaterfallViz },
  { to: '/ml/simulator', Viz: QuantileFanViz },
]

const FOOT_LINK =
  'inline-flex min-h-[40px] items-center text-[13px] text-muted transition-colors hover:text-[rgb(var(--color-text))]'

function Card({ tile, variant }: { tile: Tile; variant: 'big' | 'row' }) {
  const copy = fanRoute(tile.to)
  if (!copy) return null
  return <FanCard to={tile.to} title={copy.title} hook={copy.hook} Viz={tile.Viz} variant={variant} />
}

function SectionTitle({ id, title, sub }: { id: string; title: string; sub?: string }) {
  return (
    <div className="mb-3">
      <h2 id={id} className="text-xl font-bold tracking-tight text-[rgb(var(--color-text))]">{title}</h2>
      {sub && <p className="mt-0.5 text-[14px] text-muted">{sub}</p>}
    </div>
  )
}

export default function FanHome({ stats }: { stats: DataManifest['stats'] }) {
  const reduce = useReducedMotion()
  const numbers = stats ? fanHomeStats(stats) : []
  const modelLine = stats ? fanModelLine(stats) : null
  const hood = FAN_GROUPS.find((g) => g.id === 'hood')

  const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } }
  const rise = { hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }

  return (
    // The extra bottom padding keeps the floating assistant button off the footer links.
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 pb-24 pt-5 sm:px-6 sm:pt-8">
      <header className="relative overflow-hidden rounded-2xl border border-border bg-surface p-5 sm:p-8">
        <div className="hidden sm:block">
          <HeroTrace />
        </div>
        <div className="relative">
          <p className="font-mono text-[12px] uppercase tracking-widest text-accent">{APP_CONFIG.title}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">F1, explained by the data</h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted sm:text-base">{fanPillar('home')?.hook}</p>
          {numbers.length > 0 && <StatTiles stats={numbers} className="mt-6" />}
          {modelLine && (
            <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[14px] text-muted">
              <span>{modelLine}</span>
              <Link to="/ml/metrics" className="inline-flex min-h-[40px] items-center font-medium text-[rgb(var(--color-text))] underline underline-offset-4 hover:text-accent">
                See the scores
              </Link>
            </p>
          )}
        </div>
      </header>

      <section aria-labelledby="start-here">
        <SectionTitle id="start-here" title="Start here" sub="Four good first questions." />
        <motion.ul
          variants={stagger}
          initial={reduce ? false : 'hidden'}
          animate="show"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {START_HERE.map((t) => (
            <motion.li key={t.to} variants={rise}>
              <Card tile={t} variant="big" />
            </motion.li>
          ))}
        </motion.ul>
      </section>

      <div className="grid grid-cols-1 gap-10 xl:grid-cols-3 xl:gap-5">
        {FAN_GROUPS.filter((g) => GROUP_TILES[g.id]).map((group) => (
          <section key={group.id} aria-labelledby={`group-${group.id}`} className="flex min-w-0 flex-col">
            <SectionTitle id={`group-${group.id}`} title={group.heading} />
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-1 xl:flex-1 xl:auto-rows-fr">
              {(GROUP_TILES[group.id] ?? []).map((t) => (
                <li key={t.to}>
                  <Card tile={t} variant="row" />
                </li>
              ))}
            </ul>
            <nav aria-label={`All ${group.heading} pages`} className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-muted">See all:</span>
              {group.pillars.map((id) => {
                const pillar = pillars.find((p) => p.id === id)
                if (!pillar) return null
                return (
                  <Link
                    key={id}
                    to={pillar.path}
                    className="inline-flex min-h-[40px] items-center rounded-full border border-border px-3.5 text-[13px] font-medium text-[rgb(var(--color-text))] transition-colors hover:border-[rgb(var(--color-accent))]/60 hover:text-accent"
                  >
                    {fanPillar(id)?.label ?? pillar.label}
                  </Link>
                )
              })}
            </nav>
          </section>
        ))}
      </div>

      {hood && (
        <section aria-labelledby="group-hood">
          <SectionTitle id="group-hood" title={hood.heading} sub="Take a lap apart, or run the tyre model yourself." />
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {HOOD_TILES.map((t) => (
              <li key={t.to}>
                <Card tile={t} variant="row" />
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="border-t border-border pt-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6">
          <p className="py-2 text-[13px] text-muted">
            <span className="font-semibold text-[rgb(var(--color-text))]">{APP_CONFIG.title}</span>, a portfolio data product. It runs in your browser.
          </p>
          <nav aria-label="Site links" className="flex flex-wrap items-center gap-x-5">
            <Link to="/roadmap" className={FOOT_LINK}>{fanPillar('roadmap')?.label}</Link>
            <Link to="/how-it-works" className={FOOT_LINK}>{fanPillar('how-it-works')?.label}</Link>
            <a href="https://offthepace.mintlify.app" target="_blank" rel="noopener noreferrer" className={FOOT_LINK}>Docs</a>
            <a href={APP_CONFIG.githubUrl} target="_blank" rel="noopener noreferrer" className={FOOT_LINK}>GitHub</a>
            <a href="https://justinclarke.github.io" target="_blank" rel="noopener noreferrer" className={FOOT_LINK}>Portfolio</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
