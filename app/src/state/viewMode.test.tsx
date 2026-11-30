import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { getEffectiveMode, getFeatureOverride, getSiteMode, resetViewModeCache, setFeatureMode, setSiteMode } from './viewMode'
import FeaturePage from '../ui/layout/FeaturePage'
import Sidebar from '../ui/layout/Sidebar'
import PillarIndex from '../routes/PillarIndex'

// The mini visuals animate with framer-motion, which happy-dom cannot cancel cleanly on unmount.
vi.mock('../routes/home/tileViz', () => {
  const Stub = () => null
  return Object.fromEntries(
    ['GhostCarViz', 'SurvivalViz', 'WaterfallViz', 'PitGanttViz', 'QuantileFanViz', 'BlindTestViz', 'MetricsViz', 'DegTimelineViz', 'MatrixViz', 'RankedBarsViz', 'AffinityViz', 'WetViz', 'CornerPhaseViz', 'AirMapViz', 'EraRatingsViz', 'ScatterViz'].map((k) => [k, Stub]),
  )
})

beforeEach(() => {
  cleanup()
  localStorage.clear()
  resetViewModeCache()
})

describe('view mode store', () => {
  it('defaults to fan and persists the choice', () => {
    expect(getSiteMode()).toBe('fan')
    setSiteMode('engineer')
    expect(localStorage.getItem('otp:view-mode')).toBe('"engineer"')
    resetViewModeCache()
    expect(getSiteMode()).toBe('engineer')
  })
  it('ignores and clears legacy per-route overrides so no page is stranded in a mode', () => {
    localStorage.setItem('otp:feature-modes', JSON.stringify({ '/drivers/wet-race': 'engineer' }))
    resetViewModeCache()
    expect(getEffectiveMode('/drivers/wet-race')).toBe('fan')
    expect(getFeatureOverride('/drivers/wet-race')).toBeNull()
    expect(localStorage.getItem('otp:feature-modes')).toBe('{}')
    setFeatureMode('/drivers/wet-race', 'engineer')
    expect(getEffectiveMode('/drivers/wet-race')).toBe('fan')
    setSiteMode('engineer')
    expect(getEffectiveMode('/drivers/wet-race')).toBe('engineer')
  })
  it('survives broken storage', () => {
    const orig = Storage.prototype.setItem
    Storage.prototype.setItem = () => { throw new Error('blocked') }
    try {
      expect(() => setSiteMode('engineer')).not.toThrow()
      expect(getSiteMode()).toBe('engineer')
    } finally {
      Storage.prototype.setItem = orig
    }
  })
  it('ignores garbage in storage', () => {
    localStorage.setItem('otp:view-mode', '"banana"')
    resetViewModeCache()
    expect(getSiteMode()).toBe('fan')
  })
})

describe('Sidebar', () => {
  const renderSidebar = () => render(<MemoryRouter><Sidebar /></MemoryRouter>)
  it('renders fan groups with fan labels in fan mode', () => {
    renderSidebar()
    for (const h of ['Drivers', 'Teams & Cars', 'Race & Strategy', 'Under the hood']) {
      expect(screen.getByRole('heading', { name: h })).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: 'Where the time goes' })).toHaveAttribute('href', '/lap-decomposition')
    expect(screen.queryByRole('link', { name: 'Lap Decomposition' })).toBeNull()
  })
  it('renders today\'s flat list in engineer mode', () => {
    setSiteMode('engineer')
    renderSidebar()
    expect(screen.queryAllByRole('heading')).toHaveLength(0)
    expect(screen.getByRole('link', { name: 'Lap Decomposition' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'The Machine' })).toBeInTheDocument()
  })
})

describe('FeaturePage', () => {
  const page = () => render(
    <MemoryRouter initialEntries={['/drivers/wet-race']}>
      <FeaturePage
        title="Wet-Race Specialist"
        hook="Technical hook"
        badges={[{ label: 'What It Means', content: 'MEANS' }, { label: "How It's Calculated", content: 'CALC' }]}
        provenance={{ dataWindow: '2018-2025' }}
      >
        <div />
      </FeaturePage>
    </MemoryRouter>,
  )
  it('fan view: fan copy, notes in a closed disclosure, no per-page toggle', () => {
    page()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent("Who's the Rain King?")
    expect(screen.getByText('What am I looking at?')).toBeInTheDocument()
    expect(screen.getByText('MEANS')).toBeInTheDocument()
    expect(screen.getByText('CALC')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.queryByText(/Reset to site default/)).toBeNull()
  })
  it('engineer view: technical title, calculation tab open, prominent provenance, no per-page toggle', () => {
    setSiteMode('engineer')
    page()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Wet-Race Specialist')
    expect(screen.getByText('CALC')).toBeInTheDocument()
    expect(screen.getByTestId('provenance-prominent')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })
  it('follows the top-bar mode live', () => {
    page()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent("Who's the Rain King?")
    act(() => setSiteMode('engineer'))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Wet-Race Specialist')
  })
  it('copy link shows a Copied state and tolerates clipboard failure', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    page()
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    writeText.mockRejectedValue(new Error('denied'))
    cleanup()
    page()
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await Promise.resolve()
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
  })
})

describe('PillarIndex', () => {
  const idx = () => render(<MemoryRouter initialEntries={['/drivers']}><PillarIndex /></MemoryRouter>)
  it('shows fan cards in fan mode', () => {
    idx()
    expect(screen.getByText("Who's the Rain King?")).toBeInTheDocument()
  })
  it('shows technical labels and descriptions in engineer mode', () => {
    setSiteMode('engineer')
    idx()
    expect(screen.getByText('Wet-Race Specialist')).toBeInTheDocument()
  })
})

describe('FeaturePage "how this is calculated" drawer', () => {
  const openDrawer = (button: RegExp) => {
    render(
      <MemoryRouter initialEntries={['/drivers/wet-race']}>
        <FeaturePage title="Wet-Race Specialist" hook="Technical hook" fanNotes={<p>PLAIN NOTES</p>} methodology={<p>TECHNICAL METHOD</p>}>
          <div />
        </FeaturePage>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: button }))
    return screen.getByRole('dialog')
  }

  it('fan view: plain notes first, the technical method behind a closed disclosure', () => {
    const dialog = openDrawer(/How we worked this out/)
    expect(dialog).toHaveTextContent('How we worked this out')
    expect(dialog).toHaveTextContent('PLAIN NOTES')
    const details = screen.getByText('TECHNICAL METHOD').closest('details')!
    expect(details).toHaveTextContent('Technical details')
    expect(details.open).toBe(false)
  })

  it('engineer view: the technical method alone, in the open', () => {
    setSiteMode('engineer')
    const dialog = openDrawer(/How this is calculated/)
    expect(dialog).toHaveTextContent('Methodology')
    expect(dialog).not.toHaveTextContent('PLAIN NOTES')
    expect(screen.getByText('TECHNICAL METHOD').closest('details')).toBeNull()
  })
})
