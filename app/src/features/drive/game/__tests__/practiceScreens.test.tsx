// Corner practice on the screen: the words, the offers, the chooser, and a HUD that tells an attempt from a lap.
import { act, fireEvent, render } from '@testing-library/react'
import { createRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { practiceCorners, type Attempt, type PracticeCorner } from '../../core/practice'
import type { CornerNote } from '../../core/types'
import { Corners } from '../Corners'
import { Hud, HudWriter } from '../Hud'
import { newCar } from '../loop'
import { miniMap } from '../map'
import { Offer, onStretch, poor, withOffer } from '../offer'
import type { HudFrame } from '../session'
import { attemptWords, buttonFor, tryTime } from '../words'
import { corner, hands, L, ring, scripted } from './fakes'

const TRACK = ring()
const [ONE] = practiceCorners(TRACK, scripted().plan)
const make = (id: string): PracticeCorner => ({ ...ONE, id, label: `Turn ${id}` })
const [A, B, C] = ['5', '6', '7'].map(make)
const attempt = (x: Partial<Attempt>): Attempt => ({ corner: ONE, timeS: 12.3456, counted: true, why: null, gapS: NaN, best: false, first: false, ...x })
const text = (e: Element) => e.textContent!.replace(/\u00a0/g, ' ')

describe('what an attempt came to', () => {
  it('is said in two words, or as the gap', () => {
    const head = (x: Partial<Attempt>) => attemptWords(attempt(x)).head
    expect(head({ best: true, first: true })).toBe('Time to beat')
    expect(head({ best: true, gapS: -0.2134 })).toBe('New best \u22120.213')
    expect(head({ best: true, gapS: -0.0003 })).toBe('New best')
    expect(head({ gapS: 0.3 })).toBe('+0.300')
    expect(head({ gapS: 0 })).toBe('Level')
    expect(head({ counted: false, why: 'off', gapS: -1 })).toBe('Did not count')
    expect([tryTime(9.9996), tryTime(59.9996), tryTime(61.2)]).toEqual(['10.000', '1:00.000', '1:01.200'])
  })
  it('names the button on the device in use', () => {
    const name = (kind: 'pad' | 'keyboard', family: 'playstation' | 'xbox' | 'other') => ['Try that corner again', 'Restart the lap', 'Pause'].map((d) => buttonFor(d, { kind, label: '', family }))
    expect(name('keyboard', 'other')).toEqual(['G', 'R', 'Esc'])
    expect(name('pad', 'playstation')).toEqual(['D-pad down', 'Touchpad click', 'Options'])
    expect(name('pad', 'xbox')).toEqual(['D-pad down', 'Right stick click', 'Menu'])
  })
})

describe('offering a corner', () => {
  const note = (x: Partial<CornerNote>): CornerNote => ({ corner: corner(600), kind: 'good', brakeM: 0, apexKmh: 0, powerM: 0, ...x })
  it('only after one that cost real time', () => {
    expect([note({}), note({ kind: 'slow-apex', apexKmh: -8 }), note({ kind: 'early-brake', brakeM: -20 }), note({ kind: 'late-brake', brakeM: 20 }), note({ kind: 'early-power' })].some(poor)).toBe(false)
    expect([note({ kind: 'wide' }), note({ kind: 'slow-apex', apexKmh: -20 }), note({ kind: 'early-brake', brakeM: -45 }), note({ kind: 'late-power', powerM: 60 })].every(poor)).toBe(true)
  })
  it('once a lap, three times in all, briefly, and never once the button is known', () => {
    const o = new Offer()
    o.again(A, 0)
    expect([o.corner, o.text]).toEqual([A, 'Turn 5 again'])
    o.tick(4.9, A)
    expect(o.corner).toBe(A)
    o.tick(5, A)
    expect(o.corner).toBeNull()
    o.again(B, 6)
    expect(o.corner).toBeNull()
    for (const c of [B, C]) { o.newLap(); o.again(c, 10); expect(o.corner).toBe(c); o.clear() }
    o.newLap()
    o.again(A, 20)
    expect(o.corner).toBeNull()
    const p = new Offer()
    p.pressed()
    p.again(A, 0)
    expect(p.corner).toBeNull()
  })
  it('goes as soon as the button would mean another corner', () => {
    const o = new Offer()
    o.again(A, 0)
    o.tick(1, B)
    expect(o.corner).toBeNull()
    o.most(B, C, 0, 11)
    o.tick(10, C)
    expect([o.corner, o.text]).toEqual([B, 'Practise Turn 6'])
    o.tick(10.5, A)
    expect(o.corner).toBeNull()
  })
  it('knows the stretch across the start line', () => {
    const c = { ...ONE, start: L - 100, length: 300 }
    expect([L - 50, 150, 250, L - 150].map((s) => onStretch(c, s, L))).toEqual([true, true, false, false])
  })
  it('takes the press only when it has something to do with it', () => {
    const h = hands()
    const take = vi.fn(() => true)
    const w = withOffer(h.input, take)
    h.press('camera', 'again')
    expect(w.takeActions()).toEqual(['camera'])
    take.mockReturnValue(false)
    h.press('again')
    expect(w.takeActions()).toEqual(['again'])
    h.press('restart')
    expect(w.takeActions()).toEqual(['restart'])
    expect(take).toHaveBeenCalledTimes(2)
  })
})

describe('the corner chooser', () => {
  it('lists each corner with its best, marks the one that cost most, and shows where it is', () => {
    const pick = vi.fn()
    const v = render(<Corners track={TRACK} corners={[A, B, C]} bests={new Map([['6', 9.5]])} most="7" current="5" onPick={pick} />)
    const all = [...v.container.querySelectorAll<HTMLButtonElement>('button[data-nav]')]
    expect(all.map(text)).toEqual(['Turn 5Now–', 'Turn 69.500', 'Turn 7Most to find–'])
    act(() => all[1].focus())
    expect(v.container.querySelector('.dr-map-stretch')!.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+L/)
    fireEvent.click(all[1])
    expect(pick).toHaveBeenCalledWith(B)
  })
})

describe('the HUD in practice', () => {
  const map = miniMap(TRACK.model, 0, 220, 160)
  const keys = { again: 'G', restart: 'R', pause: 'Esc' }
  function hud(practice: PracticeCorner | null) {
    const root = createRef<HTMLDivElement>()
    const page = (c: PracticeCorner | null) => <Hud ref={root} map={map} tag="BEST" notes={[]} aids="" sectors moment={null} keys={keys} practice={c} stretch={null} />
    const v = render(page(practice))
    const w = new HudWriter(root.current!, map)
    const f: HudFrame = { car: newCar(), ghost: { s: 0, lat: 0, v: 0, throttle: 0, brake: 0, gear: 1, drs: 0 } as unknown as HudFrame['ghost'], ghostShown: false, ghostX: 0, ghostZ: 0, running: true, lapTime: 0, valid: true, delta: NaN, wrongWay: false, passed: 0, coach: null, brake: 0, throttle: 0, practice, over: false }
    let now = 0
    const at = (k: string) => root.current!.querySelector<HTMLElement>(`[data-h="${k}"]`)!
    return { v, w, f, at, root, draw: (x: Partial<HudFrame>) => w.draw(Object.assign(f, x), (now += 200)), page }
  }
  it('runs its own clock and gap, and names the corner', () => {
    const h = hud(ONE)
    h.w.chasing('to VER')
    h.w.attemptStart(null)
    h.draw({ lapTime: 2.47 })
    expect(text(h.root.current!.querySelector('.dr-practice')!)).toBe('PracticeTurn 1')
    expect(h.at('clock').textContent).toBe('2.4')
    expect(h.at('tryBest').textContent).toBe('No time')
    expect(h.at('delta').dataset.state).toBe('none')
    h.w.attemptStart(12.5)
    h.draw({ lapTime: 0 })
    expect([h.at('delta').dataset.state, h.at('deltaN').textContent]).toEqual(['level', '+0.00'])
    h.draw({ lapTime: 3, delta: -0.2 })
    expect([h.at('deltaN').textContent, h.at('deltaL').textContent, h.at('tryBest').textContent]).toEqual(['\u22120.20', 'to your best', '12.500'])
  })
  it('shows the result until the next start, and gives the lap its words back on leaving', () => {
    const h = hud(ONE)
    h.w.chasing('to VER')
    h.w.attemptStart(12.5)
    h.w.attempt(attempt({ best: true, gapS: -0.1544 }))
    h.draw({ lapTime: 12.3456, delta: -0.1544, over: true })
    expect([h.at('try').hidden, h.at('try').dataset.kind, h.at('tryHead').textContent, h.at('tryTime').textContent, h.at('clock').textContent]).toEqual([false, 'best', 'New best \u22120.154', '12.346', '12.346'])
    h.w.attemptStart(12.3456)
    expect(h.at('try').hidden).toBe(true)
    h.w.attempt(attempt({ counted: false, why: 'off' }))
    h.draw({ valid: false })
    expect(h.at('void').hidden).toBe(true) // the result says it already
    h.w.restart()
    h.v.rerender(h.page(null))
    h.draw({ practice: null, over: false, valid: true, lapTime: 61.5, delta: 0.3 })
    expect([h.at('try').hidden, h.at('clock').textContent, h.at('deltaL').textContent]).toEqual([true, '1:01.5', 'to VER'])
    expect(h.root.current!.dataset.practice).toBeUndefined()
  })
  it('puts the button and the corner on one line, and takes it away', () => {
    const h = hud(null)
    h.w.offer('Try Turn 5 again')
    expect(h.at('again').hidden).toBe(false)
    expect(h.at('again').textContent).toBe('GTry Turn 5 again')
    h.w.offer(null)
    expect(h.at('again').hidden).toBe(true)
  })
})
