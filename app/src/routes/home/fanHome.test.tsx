import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { MotionGlobalConfig } from 'framer-motion'
import type { DataManifest } from '../../data/manifest'
import { fanHomeStats, fanModelLine } from './fanStats'
import { fanRoutes } from '../../nav/fanCopy'
import { shippedRoutes } from '../../nav/assistantTools'
import FanHome from './FanHome'

// The mini visuals animate with framer-motion, which happy-dom cannot cancel cleanly on unmount.
vi.mock('./tileViz', () => {
  const Stub = () => null
  return Object.fromEntries(
    ['GhostCarViz', 'SurvivalViz', 'WaterfallViz', 'PitGanttViz', 'QuantileFanViz', 'DegTimelineViz', 'MatrixViz', 'RankedBarsViz', 'AffinityViz', 'WetViz', 'CornerPhaseViz', 'AirMapViz', 'EraRatingsViz'].map((k) => [k, Stub]),
  )
})
vi.mock('./RaceControlViz', () => ({ default: () => null }))

const STATS: NonNullable<DataManifest['stats']> = {
  total_laps: 161040, total_drivers: 43, total_circuits: 36, dbt_models: 99, ml_models: 4, ml_models_total: 5,
  seasons: '2018–2025', seasons_list: [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
}

// happy-dom cannot cancel WAAPI animations cleanly, so jump straight to the final state.
MotionGlobalConfig.skipAnimations = true

beforeEach(cleanup)

describe('fan home numbers', () => {
  it('reads laps, drivers, circuits and seasons from the manifest', () => {
    expect(fanHomeStats(STATS).map((s) => [s.label, s.value])).toEqual([
      ['Laps analysed', '161,040'], ['Drivers', '43'], ['Circuits', '36'], ['Seasons', '2018–2025'],
    ])
    expect(fanHomeStats(STATS)[3].hint).toBe('8 years of racing')
  })
  it('leaves out what the manifest does not carry', () => {
    expect(fanHomeStats({})).toEqual([])
    expect(fanHomeStats({ total_laps: 10 }).map((s) => s.label)).toEqual(['Laps analysed'])
  })
  it('words the model count only when both numbers are published', () => {
    expect(fanModelLine(STATS)).toBe('4 of 5 prediction models beat a simple guess.')
    expect(fanModelLine({ ml_models: 1, ml_models_total: 1 })).toBe('1 of 1 prediction model beats a simple guess.')
    expect(fanModelLine({ ml_models: null, ml_models_total: null })).toBeNull()
    expect(fanModelLine({ ml_models: 5 })).toBeNull()
  })
})

describe('FanHome', () => {
  const home = (stats: DataManifest['stats']) => render(<MemoryRouter><FanHome stats={stats} /></MemoryRouter>)
  it('leads with a plain hero, the four start-here questions and the sidebar groups', () => {
    home(STATS)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('F1, explained by the data')
    for (const path of ['/drivers/wet-race', '/ghost-car/standings', '/tyre-strategy/survival', '/race-craft/race-control']) {
      expect(screen.getByRole('heading', { name: fanRoutes[path].title })).toBeInTheDocument()
    }
    for (const name of ['Start here', 'Drivers', 'Teams & Cars', 'Race & Strategy']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
    expect(document.body.textContent).not.toMatch(/ONNX|dbt|Kaplan|counterfactual/i)
  })
  it('links only to shipped pages', () => {
    home(STATS)
    const shipped = new Set(shippedRoutes.map((r) => r.path))
    const internal = screen.getAllByRole('link').map((a) => a.getAttribute('href')!).filter((h) => h.startsWith('/'))
    expect(internal.filter((h) => !shipped.has(h))).toEqual([])
  })
  it('shows no numbers before the manifest arrives', () => {
    home(undefined)
    expect(screen.queryByText('Laps analysed')).toBeNull()
    expect(screen.queryByText(/simple guess/)).toBeNull()
  })
})
