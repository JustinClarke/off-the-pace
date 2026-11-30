// Engineer view against published rows with missing values. Each of these states used to end in "Something went wrong"
// or "Query failed". A missing value is shown as unknown or a dash, and exported as an empty cell, never as 0.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ComponentType } from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'
import { FilterProvider } from '../state/FilterContext'
import { setSiteMode } from '../state/viewMode'
import { compoundColor } from '../lib/colors'
import { toCsv } from '../lib/csv'
import FieldPacePage from './field-pace-curve/page'
import * as fieldPace from './field-pace-curve/transform'
import LapMapPage from './dirty-air-lap-map/page'
import * as lapMap from './dirty-air-lap-map/transform'
import DirtyAirCostPage from './dirty-air-cost/page'
import * as dirtyAir from './dirty-air-cost/transform'
import StructuralPage from './constructor-structural-pace/page'
import * as structural from './constructor-structural-pace/transform'
import CornerPage from './corner-phase-skill/page'
import * as corner from './corner-phase-skill/transform'
import GhostPage from './ghost-race-standings/page'
import * as ghost from './ghost-race-standings/transform'
import PitPage from './pit-strategy/page'
import SectorPage from './sector-decomposition/page'
import HiddenPage from './hidden-performance/page'
import { RaceChart } from './hidden-performance/HiddenPerformanceChart'
import ChampionshipChart from './counterfactual-championship/ChampionshipChart'
import * as championship from './counterfactual-championship/transform'
import WorkloadPage from './driver-workload/page'
import SimulatorControls from './degradation-simulator/SimulatorControls'
import { DEFAULT_INPUTS } from './degradation-simulator/inputs'
import type { StintOption } from './degradation-simulator/queries'

const data = vi.hoisted(() => new Map<string, unknown[]>())

vi.mock('../data/hooks/useQuery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/hooks/useQuery')>()),
  useQuery: (name: string) => ({ data: data.get(name) ?? [], isLoading: false, error: null }),
}))

const RACES = [{ race_id: '2025_6', circuit_name: 'Miami', round_number: 6 }]

function open(Page: ComponentType, url: string) {
  return render(
    <Tooltip.Provider>
      <MemoryRouter initialEntries={[url]}>
        <FilterProvider>
          <Page />
        </FilterProvider>
      </MemoryRouter>
    </Tooltip.Provider>,
  )
}

/** Body rows of the first table, as cell text. */
const cells = () =>
  within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')
    .map((tr) => within(tr).getAllByRole('cell').map((td) => td.textContent))

beforeEach(() => {
  setSiteMode('engineer')
  data.clear()
  data.set('shared.race-options', RACES)
})

describe('field pace: laps with no value', () => {
  const rows = [
    { lap_number: 1, field_pace_smoothed_s: null, field_pace_trimmed_mean_s: null, eligible_lap_count: 2, low_sample_flag: true },
    { lap_number: 2, field_pace_smoothed_s: 95, field_pace_trimmed_mean_s: 95.4, eligible_lap_count: 15, low_sample_flag: false },
    { lap_number: 3, field_pace_smoothed_s: null, field_pace_trimmed_mean_s: 94, eligible_lap_count: 4, low_sample_flag: true },
  ]

  it('renders the page and says the gaps are not zero', () => {
    data.set('field-pace.race', rows)
    open(FieldPacePage, '/aero/field-pace?season=2025&race=2025_6')
    expect(screen.getByText(/2 laps have no smoothed value/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeTruthy()
  })

  it('keeps missing values null in the chart and empty in the CSV', () => {
    const r = fieldPace.transform(rows)
    expect(r.points[0]).toMatchObject({ y: null, lo: null, hi: null, y2: null })
    expect(r.points[2]).toMatchObject({ y: null, lo: null, hi: null, y2: 94 })
    expect(r.minPace).toBe(94)
    expect(fieldPace.toCsvRows(rows)[0]).toMatchObject({ field_pace_smoothed_s: '', field_pace_trimmed_mean_s: '' })
  })

  it('keeps the race picker when a race has no rows at all', () => {
    for (const mode of ['engineer', 'fan'] as const) {
      setSiteMode(mode)
      data.set('field-pace.race', [])
      const { unmount } = open(FieldPacePage, '/aero/field-pace?season=2025&race=2025_6')
      expect(screen.getByRole('combobox')).toBeTruthy()
      expect(screen.getByText(mode === 'fan' ? 'No lap times to show for this race' : /No field pace data is published/)).toBeTruthy()
      unmount()
    }
  })

  it('gives each explanation tab its own label', () => {
    open(FieldPacePage, '/aero/field-pace?season=2025')
    for (const name of ['What It Means', 'Why It Matters', "How It's Calculated"]) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('says so when no lap of the race was measured', () => {
    data.set('field-pace.race', [rows[0]])
    open(FieldPacePage, '/aero/field-pace?season=2025&race=2025_6')
    expect(screen.getByText(/No field pace value was measured/)).toBeTruthy()
    expect(fieldPace.transform([rows[0]])).toMatchObject({ minPace: null, maxPace: null })
  })
})

describe('lap air map: laps with no reading', () => {
  const rows = [
    { driver_id: 'AAA', lap_number: 1, air_state_dominant: null, dirty_air_thermal_load_surface: null, gap_ahead_min_s: null },
    { driver_id: 'AAA', lap_number: 2, air_state_dominant: 'dirty_air', dirty_air_thermal_load_surface: null, gap_ahead_min_s: 0.4 },
  ]

  it('renders the page with an unknown key', () => {
    data.set('dirty-air-lap-map.race', rows)
    open(LapMapPage, '/aero/lap-map?season=2025&race=2025_6')
    expect(screen.getByText('Unknown (no reading)')).toBeTruthy()
  })

  it('never draws an unknown lap as free air, and keeps a known state coloured', () => {
    const { cells: drawn } = lapMap.transform(rows)
    expect(drawn[0].color).toBe(lapMap.NO_READING_COLOR)
    expect(drawn[1].color).toContain('194')
    expect(drawn.every((c) => c.value !== null && c.value !== 0)).toBe(true)
    expect(lapMap.toCsvRows(rows)[0]).toMatchObject({ air_state_dominant: '', dirty_air_thermal_load_surface: '', gap_ahead_min_s: '' })
  })
})

describe('dirty air cost: a driver with no measured total', () => {
  // As the query returns them: with no measured lap, the count of charged laps comes back 0.
  const rows = [
    { driver_id: 'BOT', total_dirty_air_cost_s: null, avg_tax_s: null, taxed_laps: 0, total_laps: 19 },
    { driver_id: 'AAA', total_dirty_air_cost_s: 3.2, avg_tax_s: 0.1, taxed_laps: 9, total_laps: 50 },
  ]

  it('lists the driver last, unranked, with dashes', () => {
    data.set('dirty-air-cost.race', rows)
    open(DirtyAirCostPage, '/aero/dirty-air?season=2025&race=2025_6')
    expect(cells()).toEqual([
      ['1', 'AAA', '3.20s', '0.100s', '9', '50'],
      ['—', 'BOT', '—', '—', '—', '19'],
    ])
    expect(dirtyAir.toCsvRows(rows)[0]).toMatchObject({ total_dirty_air_cost_s: '', avg_tax_s: '', taxed_laps: '' })
  })
})

describe('structural pace: a team with no estimate', () => {
  const row = (constructor_id: string, pace: number | null) => ({
    constructor_id, constructor_structural_pace_s: pace, constructor_structural_pace_se_s: pace === null ? null : 0.1,
    constructor_structural_pace_ci_low_s: pace === null ? null : pace - 0.2,
    constructor_structural_pace_ci_high_s: pace === null ? null : pace + 0.2,
    panel_observations_n: pace === null ? 0 : 20, races_n: 1,
  })
  const rows = [row('Alpine', null), row('McLaren', -0.5)]

  it('renders dashes and no rank', () => {
    data.set('constructor-structural-pace.data', rows)
    open(StructuralPage, '/constructors/structural?season=2025&race=2025_6')
    expect(cells().map((r) => r.slice(0, 4))).toEqual([
      ['1', 'McLaren', '-0.500s', '[-0.70, -0.30]'],
      ['—', 'Alpine', '—', '—'],
    ])
    const csv = toCsv(structural.toCsvRows(structural.transform(rows), 'race'))
    expect(csv.split('\n')[2]).toBe(',Alpine,,,,,,0,1')
  })
})

describe('corner skill: a phase score that is missing', () => {
  const row = (driver_id: string, index: number | null) => ({
    driver_id, braking_skill_s: 0.01, mid_corner_skill_s: 0.02, exit_skill_s: index === null ? null : 0.03,
    braking_skill_z: 0.1, mid_corner_skill_z: 0.2, exit_skill_z: index === null ? null : 0.3,
    corner_skill_index: index, mapped_corners: 200,
  })
  const rows = [row('NOR', null), row('AAA', -1)]

  it('renders dashes and no rank', () => {
    data.set('corner-phase-skill.season', rows)
    open(CornerPage, '/drivers/corner-skill?season=2019')
    expect(cells()).toEqual([
      ['1', 'AAA', '+0.10', '+0.20', '+0.30', '-1.00', '200'],
      ['—', 'NOR', '+0.10', '+0.20', '—', '—', '200'],
    ])
    expect(corner.toCsvRows(corner.transform(rows))[1]).toMatchObject({ rank: '', exit_skill_z: '', corner_skill_index: '' })
  })
})

describe('ghost standings: drivers with no estimate (Min. races 1)', () => {
  const row = (driver_id: string, pace: number | null) => ({
    driver_id, circuit_id: 'mugello', circuit_name: 'Mugello', era_key: 'pre2022', era_label: '2018–2021',
    n_obs: pace === null ? 1 : 3, seasons_observed_n: 1, raw_affinity_s: -0.9, shrunk_affinity_s: pace,
    shrunk_affinity_se_s: pace === null ? null : 0.1, shrunk_affinity_ci_low_s: pace === null ? null : pace - 0.2,
    shrunk_affinity_ci_high_s: pace === null ? null : pace + 0.2, affinity_confidence: pace === null ? 0.1667 : 0.375,
    constructor_id: 'Mercedes',
  })
  const rows = [row('NEW', null), row('SLO', 0.2), row('FST', -0.1)]

  it('ranks only the estimates and lists the rest with dashes', () => {
    data.set('ghost-race-standings.data', rows)
    open(GhostPage, '/ghost-car/standings?circuit=mugello&era=pre2022&min=1')
    expect(cells().map((r) => r.slice(0, 5))).toEqual([
      ['1', 'FST', '-0.10s', ' ', '[-0.30, 0.10]'],
      ['2', 'SLO', '+0.20s', '+0.30s', '[0.00, 0.40]'],
      ['—', 'NEW', '—', '—', '—'],
    ])
  })

  it('does not let a missing estimate lead or set the gaps', () => {
    const r = ghost.transform(rows)!
    expect(r.entries.map((e) => e.driverId)).toEqual(['FST', 'SLO'])
    expect(r.entries[0].gapToLeaderS).toBe(0)
    expect(ghost.toCsvRows(r)[2]).toMatchObject({ rank: '', driver_id: 'NEW', affinity_s: '', gap_to_leader_s: '' })
  })

  it('renders a circuit where nobody has an estimate', () => {
    data.set('ghost-race-standings.data', [rows[0]])
    open(GhostPage, '/ghost-car/standings?circuit=mugello&era=pre2022&min=1')
    expect(cells().map((r) => r[1])).toEqual(['NEW'])
  })
})

describe('pit strategy: a stint with no recorded tyre', () => {
  const stint = (stint_number: number, compound: string | null) => ({
    driver_id: 'AAA', constructor_id: 'x', stint_number, compound, start_lap: stint_number === 1 ? 1 : 3,
    end_lap: stint_number === 1 ? 2 : 20, stint_length_laps: 2, next_compound: null, cliff_lap_in_stint: null,
    tyre_management_score: null, verdict: null, overrun_laps: 3, opportunity_cost_s: 2, optimal_pit_lap_in_stint: null,
    pit_lane_loss_s: null, optimal_pit_lap_confidence: null,
  })

  it('renders the chart, marking the tyre unknown, with no made-up race length', () => {
    data.set('pit-strategy.gantt', [stint(1, null), stint(2, 'HARD')])
    data.set('pit-strategy.race-summary', [{ total_laps: null, driver_count: 1 }])
    const { container } = open(PitPage, '/tyre-strategy/pit-gantt?season=2025&race_id=2025_6')
    expect(screen.getByText('? = compound not recorded')).toBeTruthy()
    const labels = [...container.querySelectorAll('svg text')].map((t) => t.textContent)
    expect(labels).toContain('?')
    expect(labels).toContain('21')
    expect(labels).not.toContain('71')
  })

  it('gives an unknown compound the neutral colour', () => {
    expect(compoundColor(null)).toBe(compoundColor('no such tyre'))
  })
})

describe('sector decomposition: a race with no published file', () => {
  it('shows an empty state and keeps the race picker', () => {
    data.set('sector-decomposition.race', [])
    open(SectorPage, '/lap-decomposition/sectors?season=2025&race=2025_6')
    expect(screen.getByText(/No sector timing is published for this race/)).toBeTruthy()
    expect(screen.getByRole('combobox')).toBeTruthy()
    expect(screen.queryByText('Query failed')).toBeNull()
  })
})

describe('hidden performance, season view: a team with no adjusted mean', () => {
  const row = (ego_driver_id: string, mean: number | null) => ({
    ego_driver_id, ego_constructor_id: mean === null ? null : 'x', mean_raw_delta: -1, mean_adjusted_delta: mean,
    sd_adjusted_delta: null, n_races: 3, total_laps: 150, mean_confidence: 0.6, driver_season_rating: null,
  })

  it('renders, keeping the missing mean last', () => {
    data.set('hidden-performance.constructors', [{ host_constructor_id: 'Ferrari' }])
    // The query's order: best adjusted mean first, missing last.
    data.set('hidden-performance.season', [row('AAA', -2), row('BBB', 1), row('NUL', null)])
    // The page opens on the single-race view, which needs a row before the view switch is shown.
    data.set('hidden-performance.data', [{
      ego_driver_id: 'AAA', ego_constructor_id: 'x', race_id: '2025_6', circuit_name: 'Miami',
      predicted_finish_position: 5, actual_finish_position: 7, delta_vs_actual_position: 2, adjusted_delta: 1,
      adjusted_delta_z: 1, finish_pos_se: 1, avg_recombination_confidence: 0.6, laps_counted: 50,
      affinity_shrunk_s: null, affinity_confidence: null, driver_season_rating: null,
    }])
    open(HiddenPage, '/ghost-car/hidden?season=2025&constructor=Ferrari')
    fireEvent.click(screen.getByRole('button', { name: 'Season' }))
    expect(cells().map((r) => r[0])).toEqual(['AAA', 'BBB', 'NUL'])
  })
})

describe('hidden performance, single races: a drive with no adjusted delta', () => {
  const entry = (driver: string, adjustedDelta: number | null) => ({
    driver, team: null, race: 'Miami', predicted: 5, actual: 7, delta: 2, adjustedDelta, adjustedDeltaZ: null,
    finishPosSe: null, confidence: 0.6, laps: 50, affinityS: null, affinityConf: null, driverRating: null,
  })

  it('ranks it last, not as a delta of 0', () => {
    render(<RaceChart data={[entry('NUL', null), entry('BBB', 1), entry('AAA', -2)]} />)
    expect(cells().map((r) => r[0])).toEqual(['AAA', 'BBB', 'NUL'])
  })
})

describe('counterfactual championship table', () => {
  it('gives every column its own React key, and shows the rank move', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const row = { ghost_points: 10, races_counted: 20, avg_confidence: 0.6 }
    const { ghostStandings } = championship.transform([
      { ...row, ego_driver_id: 'AAA', ghost_points: 20, actual_points: 5 },
      { ...row, ego_driver_id: 'BBB', actual_points: 15 },
    ])
    render(<ChampionshipChart data={ghostStandings} coverageWarning={false} />)
    expect(error.mock.calls.filter((c) => String(c[0]).includes('same key'))).toEqual([])
    expect(cells().map((r) => r[5])).toEqual(['+1', '-1'])
    error.mockRestore()
  })
})

describe('driver workload: a driver with no push value', () => {
  it('shows a dash, not 0', () => {
    data.set('driver-workload.season', [{
      driver_id: 'AAA', avg_stint_age_laps: 18, avg_push_residual: null, avg_dirty_air_share: 0.2, cliff_flag_pct: null, total_laps: 60,
    }])
    open(WorkloadPage, '/drivers/workload?season=2025')
    expect(cells()[0].slice(0, 5)).toEqual(['AAA', '—', '18.0 laps', '20.0%', '—'])
  })
})

describe('simulator replay: a stint with no recorded tyre', () => {
  const option: StintOption = {
    stint_id: 's1', race_id: '2018_3', circuit_name: 'Shanghai', circuit_id: 'shanghai', season: 2018, driver_id: 'VET',
    constructor_id: 'Ferrari', compound: null, stint_length: 12, stint_number: 1,
  }

  it('cannot be loaded, and says why', () => {
    const onSelectStint = vi.fn()
    render(
      <SimulatorControls
        inputs={DEFAULT_INPUTS} onChange={() => {}} mode="replay" onModeChange={() => {}} stintOptions={[option]}
        selectedStintId={null} onSelectStint={onSelectStint} onReset={() => {}} circuitOptions={[]} circuitId={null}
        era="pre2022" onSelectCircuit={() => {}} onSelectEra={() => {}}
      />,
    )
    const pick = (placeholder: string) => screen.getByRole('option', { name: placeholder }).closest('select')!
    fireEvent.change(pick('Grand Prix…'), { target: { value: '2018_3' } })
    fireEvent.change(pick('Driver…'), { target: { value: 'VET' } })
    const stint = screen.getByRole('option', { name: 'Stint 1 · tyre not recorded · 12 laps' }) as HTMLOptionElement
    expect(stint.disabled).toBe(true)
    expect(screen.getByText('A stint with no recorded tyre cannot be replayed.')).toBeTruthy()
    expect(onSelectStint).not.toHaveBeenCalledWith('s1')
  })
})

describe('pit strategy on the light theme', () => {
  const stint = {
    driver_id: 'AAA', constructor_id: 'x', stint_number: 1, compound: 'HARD', start_lap: 1, end_lap: 20,
    stint_length_laps: 20, next_compound: null, cliff_lap_in_stint: 12, tyre_management_score: null, verdict: null,
    overrun_laps: null, opportunity_cost_s: null, optimal_pit_lap_in_stint: 10, pit_lane_loss_s: null,
    optimal_pit_lap_confidence: 0.5,
  }

  it('draws no mark in a colour that only shows on a dark page', () => {
    data.set('pit-strategy.gantt', [stint])
    const { container } = open(PitPage, '/tyre-strategy/pit-gantt?season=2025&race_id=2025_6')
    const chart = container.querySelector('svg[preserveAspectRatio="none"]')!
    // The hard tyre follows the theme instead of being near white everywhere.
    expect(chart.querySelector('rect[style*="pointer"]')!.getAttribute('fill')).toBe('rgb(var(--color-tyre-hard))')
    expect([...chart.querySelectorAll('rect, line')].map((e) => e.getAttribute('stroke') ?? e.getAttribute('fill')))
      .not.toContain('rgba(255,255,255,0.06)')
    expect(chart.querySelector('line[stroke-dasharray]')!.getAttribute('stroke')).toBe('rgba(0,0,0,0.85)')
    fireEvent.mouseMove(chart.querySelector('rect[style*="pointer"]')!)
    expect(screen.getByText(/AAA · Stint 1/).parentElement!.className).toContain('bg-[rgb(var(--color-bg))]')
  })
})
