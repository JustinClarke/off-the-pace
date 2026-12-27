// The drive's own page with the picture and the sound left out: what survives losing the graphics card, and the pause menu.
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_ASSISTS, type GhostFile, type LoadedTrack } from '../../core/types'
import { DEFAULT_SETTINGS } from '../../core/store'
import { LapBook } from '../../core/book'
import { targetsFrom } from '../../core/targets'
import type { Done } from '../words'
import { hands, L, ring, steady } from './fakes'

const stage = vi.hoisted(() => ({ views: [] as { onLost?: () => void; ready: unknown }[], track: null as unknown }))
vi.mock('../../view', () => ({
  createView: () => {
    const none = () => {}
    const v = { ready: Promise.resolve(), ghostScreen: { x: 0, y: 0, visible: false, distance: 0 }, resize: none, setCamera: none, setGhostColor: none, setGhostKind: none, setCoach: none, setGuide: none, setCalm: none, setStartLights: none, coachNow: none, lapFlash: none, render: none, dispose: none }
    stage.views.push(v)
    return v
  },
}))
vi.mock('../../audio', () => ({ createAudio: () => ({ start: async () => {}, update() {}, cue() {}, setVolume() {}, suspend() {}, dispose() {} }) }))
vi.mock('../../core/reference', () => ({ loadReference: async () => ({ lat: () => 0, v: () => 40 }) }))
vi.mock('../../core/loader', async (real) => {
  const t = steady()
  const ghost = { name: 'Max Verstappen', color: '#3671c6', lap: 3, hz: t.hz, timeS: t.timeS, s: [...t.s], lat: [...t.lat], v: [...t.v], throttle: [...t.throttle], brake: [...t.brake], gear: [...t.gear], drs: [...t.drs] }
  return { ...(await real<object>()), loadDriveTrack: async () => stage.track, loadGhost: async () => ghost as unknown as GhostFile }
})

const TRACK: LoadedTrack = (() => {
  const t = ring()
  return { ...t, file: { ...t.file, ghosts: [{ driver: 'VER', name: 'Max Verstappen', team: '', color: '#3671c6', lap: 3, timeS: L / 50 }] as unknown as typeof t.file.ghosts } }
})()

async function open() {
  stage.track = TRACK
  stage.views = []
  const { default: DrivePage } = await import('..')
  const v = render(<MemoryRouter initialEntries={['/drive/2000_1']}><Routes><Route path="/drive/:raceId" element={<DrivePage />} /></Routes></MemoryRouter>)
  const q = (s: string) => v.container.querySelector<HTMLElement>(s)
  const press = async (text: string | RegExp) => fireEvent.click(await v.findByRole('button', { name: text }))
  const pause = async () => {
    // Keys are read once a frame, and not before the count has begun.
    await waitFor(() => expect(q('.dr-count') ?? q('.dr-run[data-phase="run"]')).not.toBeNull())
    fireEvent.keyDown(window, { code: 'Escape' })
    fireEvent.keyUp(window, { code: 'Escape' })
    await waitFor(() => expect(q('.dr-pause')).not.toBeNull())
  }
  const loseAndRetry = async () => {
    const n = stage.views.length
    act(() => stage.views[n - 1].onLost!())
    await press('Try again')
    await waitFor(() => expect(stage.views.length).toBe(n + 1))
  }
  return { v, q, press, pause, loseAndRetry, practising: () => q('.dr-practice b')?.textContent ?? null }
}
afterEach(() => { cleanup(); localStorage.clear() })

it('a corner picked in the pause menu is still being practised after the graphics are lost', async () => {
  const g = await open()
  await g.press('Drive')
  await g.pause()
  await g.press('Practise a corner')
  await g.press(/^Turn 1/)
  await waitFor(() => expect(g.practising()).toBe('Turn 1'))
  await g.loseAndRetry()
  expect(g.practising()).toBe('Turn 1')
})

it('a corner picked at the start and then left does not come back', async () => {
  const g = await open()
  await g.press('Practise a corner')
  await g.press(/^Turn 1/)
  await waitFor(() => expect(g.practising()).toBe('Turn 1'))
  await g.pause()
  await g.press('Back to full laps')
  await waitFor(() => expect(g.practising()).toBeNull())
  await g.loseAndRetry()
  expect(g.practising()).toBeNull()
})

it('a driver picked in the pause menu is still being chased, though the graphics went with the menu up', async () => {
  const g = await open()
  await g.press('Drive')
  await g.pause()
  await g.press('Change who to chase')
  fireEvent.click(g.q('.dr-chase button:last-child')!)
  await waitFor(() => expect(g.q('.dr-run')!.dataset.chase).toBe('driver'))
  await g.loseAndRetry()
  expect(g.q('.dr-run')!.dataset.chase).toBe('driver')
})

it('the review offers a corner to practise only where its rows are corners', async () => {
  const { Pause } = await import('../Run')
  const none = () => {}
  const page = (track: LoadedTrack, label: string) => {
    const done = { n: 1, who: 'your old best', notes: [], result: { timeS: 24, valid: true, why: null, sectors: null, trace: null }, outcome: { verdict: 'slower', first: false, gapS: 0.2, bestGapS: 0.2, prevGapS: 0.2, sectorGains: [0, 0, 0] }, review: [{ zone: { label, from: 0, to: L, apexFrom: 500, apexTo: 700 }, lostS: 0.2, why: null }] } as unknown as Done
    const v = render(<Pause input={hands().input} track={track} targets={targetsFrom(24)} why="player" done={done} book={new LapBook('2000_1', DEFAULT_ASSISTS, L)} mode="best" driver={null} fetching={null} problem={null} assists={DEFAULT_ASSISTS} settings={DEFAULT_SETTINGS} changed={false} offs={false} practice={null} tried={null} bestAt={() => null} onPractise={none} onFullLaps={none} onChase={none} onResume={none} onRestart={none} onLeave={none} onAssists={none} onSettings={none} />)
    const t = v.container.textContent!
    v.unmount()
    return t.includes('Choose a corner to practise it.')
  }
  expect(page(TRACK, 'Turn 1')).toBe(true)
  expect(page({ ...TRACK, file: { ...TRACK.file, track: { ...TRACK.file.track, corners: [] } } }, 'Part 1 of the lap')).toBe(false)
})
