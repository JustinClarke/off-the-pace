import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import {
  clearFavouriteDriver, getFavouriteDriver, isFavouriteOf, normaliseDriverCode, pickDriver,
  resetFavouriteDriverCache, setFavouriteDriver, useFavouriteDriver,
} from './favouriteDriver'
import RankedTable from '../ui/charts/RankedTable'
import { favouriteRowClass } from '../ui/favourite'
import { groupRoster } from '../data/hooks/useDriverRoster'

beforeEach(() => {
  cleanup()
  localStorage.clear()
  resetFavouriteDriverCache()
})
afterEach(() => { vi.restoreAllMocks() })

describe('favourite driver store', () => {
  it('starts empty, persists a pick, and reloads it', () => {
    expect(getFavouriteDriver()).toBeNull()
    setFavouriteDriver('VER')
    expect(localStorage.getItem('otp:favourite-driver')).toBe('"VER"')
    resetFavouriteDriverCache()
    expect(getFavouriteDriver()).toBe('VER')
  })
  it('clears properly, in memory and in storage', () => {
    setFavouriteDriver('HAM')
    clearFavouriteDriver()
    expect(getFavouriteDriver()).toBeNull()
    expect(localStorage.getItem('otp:favourite-driver')).toBe('null')
    resetFavouriteDriverCache()
    expect(getFavouriteDriver()).toBeNull()
  })
  it('ignores a corrupt or hostile stored value', () => {
    for (const raw of ['"ver"', '"VERSTAPPEN"', '42', '{', '"<b>"']) {
      localStorage.setItem('otp:favourite-driver', raw)
      resetFavouriteDriverCache()
      expect(getFavouriteDriver()).toBeNull()
    }
  })
  it('refuses an invalid code', () => {
    setFavouriteDriver('VER')
    setFavouriteDriver('nope')
    expect(getFavouriteDriver()).toBeNull()
    expect(normaliseDriverCode('LEC')).toBe('LEC')
    expect(normaliseDriverCode(null)).toBeNull()
  })
  it('still works for the session when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    resetFavouriteDriverCache()
    expect(getFavouriteDriver()).toBeNull()
    expect(() => setFavouriteDriver('NOR')).not.toThrow()
    expect(getFavouriteDriver()).toBe('NOR')
    expect(() => clearFavouriteDriver()).not.toThrow()
    expect(getFavouriteDriver()).toBeNull()
  })
})

describe('highlight helpers', () => {
  it('isFavouriteOf is exact and null-safe', () => {
    expect(isFavouriteOf('VER', 'VER')).toBe(true)
    expect(isFavouriteOf('VER', 'HAM')).toBe(false)
    expect(isFavouriteOf(null, 'VER')).toBe(false)
    expect(isFavouriteOf('VER', undefined)).toBe(false)
    expect(isFavouriteOf('VER', 7)).toBe(false)
  })
  it('favouriteRowClass is empty unless favourite', () => {
    expect(favouriteRowClass(false)).toBe('')
    expect(favouriteRowClass(true)).toContain('--color-favourite')
  })
  it('pickDriver: URL wins, then the favourite if on offer, then the fallback', () => {
    expect(pickDriver('LEC', 'VER', ['VER', 'LEC'])).toBe('LEC')
    expect(pickDriver(null, 'VER', ['VER', 'LEC'])).toBe('VER')
    expect(pickDriver('', 'VER', ['VER'])).toBe('VER')
    expect(pickDriver(null, 'VER', ['LEC'], 'LEC')).toBe('LEC')
    expect(pickDriver(null, null, ['LEC'])).toBeNull()
  })
  it('groupRoster puts the selected season first and filters by name or code', () => {
    const roster = [
      { code: 'ALO', display: 'Fernando Alonso', seasons: [2018, 2024] },
      { code: 'RAI', display: 'Kimi Raikkonen', seasons: [2018] },
      { code: 'VER', display: 'Max Verstappen', seasons: [2018, 2024] },
    ]
    const g = groupRoster(roster, 2024)
    expect(g.grid.map(d => d.code)).toEqual(['ALO', 'VER'])
    expect(g.others.map(d => d.code)).toEqual(['RAI'])
    expect(groupRoster(roster, 2024, 'kimi').others).toHaveLength(1)
    expect(groupRoster(roster, 2024, 'ver').grid.map(d => d.code)).toEqual(['VER'])
  })
})

describe('shared hook and RankedTable', () => {
  function Probe() {
    const { favourite, isFavourite, setFavourite } = useFavouriteDriver()
    return (
      <div>
        <span data-testid="fav">{favourite ?? 'none'}</span>
        <span data-testid="is">{String(isFavourite('HAM'))}</span>
        <button onClick={() => setFavourite('HAM')}>pick</button>
      </div>
    )
  }
  it('re-renders subscribers when the favourite changes', () => {
    render(<Probe />)
    expect(screen.getByTestId('fav').textContent).toBe('none')
    fireEvent.click(screen.getByText('pick'))
    expect(screen.getByTestId('fav').textContent).toBe('HAM')
    expect(screen.getByTestId('is').textContent).toBe('true')
    act(() => clearFavouriteDriver())
    expect(screen.getByTestId('fav').textContent).toBe('none')
  })
  it('RankedTable marks the favourite row and keeps it past the row cut-off', () => {
    const rows = [{ d: 'AAA' }, { d: 'BBB' }, { d: 'CCC' }, { d: 'DDD' }]
    const { container } = render(
      <RankedTable rows={rows} columns={[{ key: 'd', header: 'Driver' }]} initialRows={2} isRowHighlighted={r => r.d === 'DDD'} />,
    )
    const marked = container.querySelectorAll('tr[data-favourite="true"]')
    expect(marked).toHaveLength(1)
    expect(marked[0].textContent).toContain('DDD')
    expect(screen.queryByText('CCC')).toBeNull()
  })
})
