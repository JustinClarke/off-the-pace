// Both pages, rendered from fixtures whose result fields carry marker words, so any leak is found by a text search.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DriverInfo, RaceIndexEntry } from '../core/types'
import { resetFavouriteDriverCache } from '@/state/favouriteDriver'
import { clearReplayCache } from './data'
import LobbyPage from './LobbyPage'
import RacesPage from './RacesPage'

const entry = (o: Partial<RaceIndexEntry> = {}): RaceIndexEntry => ({
  raceId: '2019_12', season: 2019, round: 12, name: 'Hungarian Grand Prix', circuit: 'Hungaroring', country: 'Hungary',
  date: '2019-08-04', laps: 70, durationS: 5700, outline: 'M0 0L10 0L10 10Z', wet: false, safetyCars: 0, redFlags: 0, bytes: 1, ...o,
})
const driver = (code: string, name: string, grid: number, finish: number): DriverInfo => ({
  code, number: 1, name, team: 'Team', teamId: 't', color: '#1e41ff', grid, finish, status: `SPOILER-${code}`, points: 987, retiredT: 4321, hasTelemetry: true,
})
const raceFile = (raceId: string) => ({
  schema: 1, raceId, season: 2019, round: 12, name: 'Hungarian Grand Prix', circuit: 'Hungaroring', country: 'Hungary', date: '2019-08-04', totalLaps: 70, scheduledLaps: 70,
  tStart: -60, tEnd: 5700, lightsOutUtc: null, track: null, laps: [], stints: [], pits: [], status: [], messages: [], weather: [], positions: null, gaps: ['One gap.'],
  drivers: [driver('AAA', 'Ann Alpha', 2, 1), driver('BBB', 'Bob Beta', 1, 2), { ...driver('CCC', 'Cat Gamma', 3, 3), hasTelemetry: false }],
  moments: [{ id: 'm', t: 1, tEnd: 2, lap: 1, kind: 'finish', title: 'SPOILER-MOMENT', body: '', drivers: [], importance: 5, origin: 'data' }],
  journeys: [{ id: 'j1', title: 'A short trip', hook: 'Two stops.', driver: 'AAA', kind: 'driver', origin: 'data',
    steps: [{ t: 0, tEnd: 120, driver: 'AAA', view: 'map', speed: 1, caption: 'SPOILER-CAPTION' }] }],
})

let index: RaceIndexEntry[]
let broken: string[]
beforeEach(() => {
  index = [entry(), entry({ raceId: '2020_3', season: 2020, name: 'Italian Grand Prix', country: 'Italy', circuit: 'Monza', safetyCars: 1 })]
  broken = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (broken.some((b) => url.includes(b))) throw new Error('offline')
    const id = /(\d{4}_\d+)\/race\.json/.exec(url)?.[1]
    const body = url.endsWith('index.json') ? { schema: 1, races: index } : index.some((r) => r.raceId === id) ? raceFile(id!) : null
    return new Response(JSON.stringify(body), { status: body ? 200 : 404, headers: { 'content-type': 'application/json' } })
  }))
})
afterEach(() => { clearReplayCache(); localStorage.clear(); resetFavouriteDriverCache(); vi.unstubAllGlobals() })

function open(path: string) {
  const router = createMemoryRouter([
    { path: '/races', element: <RacesPage /> },
    { path: '/races/:raceId', element: <LobbyPage /> },
    { path: '/races/:raceId/watch', element: <p>watching</p> },
  ], { initialEntries: [path] })
  return { router, ...render(<main><RouterProvider router={router} /></main>) }
}
const href = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href')

describe('/races', () => {
  it('lists races, features one by its rule, and filters as you type', async () => {
    const { router } = open('/races')
    expect(await screen.findByText('The shortest race here with a safety car and no stoppage.')).toBeInTheDocument()
    expect(screen.queryByText('Continue watching')).toBeNull()
    fireEvent.change(screen.getByLabelText('Search races'), { target: { value: 'hungary' } })
    expect(await screen.findByText('1 of 2 races')).toBeInTheDocument()
    expect(screen.queryByText(/Italian/)).toBeNull()
    fireEvent.submit(screen.getByRole('search'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/races/2019_12'))
  })
  it('offers a way out when nothing matches', async () => {
    open('/races?q=narnia')
    expect(await screen.findByText('Nothing matches “narnia”')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show every race' }))
    expect(await screen.findByText('2 races')).toBeInTheDocument()
  })
  it('continues where the player left off, and ignores a race it does not have', async () => {
    localStorage.setItem('rp-last', JSON.stringify({ raceId: '2019_12', driver: 'BBB', t: 1234.5, lap: 14, savedAt: 1 }))
    const { unmount } = open('/races')
    expect(await screen.findByText('BBB · lap 14 of 70')).toBeInTheDocument()
    expect(href(/Continue watching/)).toBe('/races/2019_12/watch?driver=BBB&t=1235')
    unmount()
    localStorage.setItem('rp-last', JSON.stringify({ raceId: '1999_1', driver: 'BBB', t: 1, lap: 1, savedAt: 1 }))
    open('/races')
    await screen.findByText('2 races')
    expect(screen.queryByText('Continue watching')).toBeNull()
  })
  it('recovers from a failed load', async () => {
    broken = ['index.json']
    open('/races')
    expect(await screen.findByText('The races did not load')).toBeInTheDocument()
    broken = []
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('2 races')).toBeInTheDocument()
  })
})

describe('/races/:raceId', () => {
  it('links every way in', async () => {
    localStorage.setItem('otp:favourite-driver', '"AAA"')
    open('/races/2019_12')
    await screen.findByText('Alpha')
    expect(href(/Ride with Ann Alpha.*from 2nd, your driver/)).toBe('/races/2019_12/watch?driver=AAA&view=onboard')
    expect(href(/A short trip/)).toBe('/races/2019_12/watch?driver=AAA&journey=j1')
    expect(href(/I am watching the race too/)).toBe('/races/2019_12/watch?driver=AAA&sync=1')
    expect(screen.getByText('One gap.')).toBeInTheDocument()
  })
  it('keeps every result out of the page until asked, and forgets on the next visit', async () => {
    const { container, router } = open('/races/2019_12')
    await screen.findByText('Alpha')
    const leak = /SPOILER|987|4321/
    expect(container.innerHTML).not.toMatch(leak)
    // Grid order (Beta first), not finishing order (Alpha first).
    expect(container.innerHTML.indexOf('Beta')).toBeLessThan(container.innerHTML.indexOf('Alpha'))
    fireEvent.click(screen.getByRole('button', { name: 'Show the result' }))
    expect(container.innerHTML).toContain('SPOILER-AAA')
    expect(container.innerHTML).not.toMatch(/SPOILER-(MOMENT|CAPTION)/)
    await router.navigate('/races/2020_3')
    await screen.findByText('Alpha')
    expect(container.innerHTML).not.toMatch(leak)
    await router.navigate('/races/2019_12')
    await screen.findByText('Alpha')
    expect(container.innerHTML).not.toMatch(leak)
  })
  it('shows a driver with no data without a way in or a reason', async () => {
    localStorage.setItem('otp:favourite-driver', '"CCC"')
    const { container } = open('/races/2019_12')
    const seat = (await screen.findByText('Gamma')).closest('li')!
    expect(seat).toHaveTextContent('No data')
    expect(seat.querySelector('a')).toBeNull()
    expect(container.innerHTML).not.toContain('driver=CCC')
    expect(href(/I am watching the race too/)).toBe('/races/2019_12/watch?driver=BBB&sync=1')
  })
  it('tells a wrong address from a failed load', async () => {
    const { unmount } = open('/races/1999_1')
    expect(await screen.findByText('No race here')).toBeInTheDocument()
    unmount()
    broken = ['race.json']
    open('/races/2019_12')
    expect(await screen.findByText('The grid did not load')).toBeInTheDocument()
  })
})
