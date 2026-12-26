import { describe, expect, it } from 'vitest'
import type { Engine } from '../../core/engine'
import type { PosSample } from '../../core/types'
import { bestBefore, lapsFor, newestLap, opening, parsePick, writePick } from '../choose'
import { apart, rivalColor } from '../colors'
import { brakePoint, compareLaps, CORNER_CLOSE_S, decisive, type Comparison } from '../compare'
import { caveats } from '../fair'
import { traceLap } from '../lap'
import { createTwin } from '../twin'
import { cornerSentence, gainText, headline, type Names } from '../words'
import { change, CORNERS, LENGTH, makeDuel, PLAIN, SECTORS, type Drive, type Script } from './track'

const LATE = 1e6
const N: Names = ['Ash', 'Birch']
const duel = (e: Engine, a: string, b: string, lap = 2, until = LATE, vs = lap): Comparison =>
  compareLaps(traceLap(e, a, lap, until)!, traceLap(e, b, vs, until)!, CORNERS, SECTORS)
const pair = (a: Drive, b: Drive, shift = 1.3, row?: Script['row']) =>
  makeDuel([{ code: 'AAA', offset: 0, laps: [PLAIN, a, PLAIN], row }, { code: 'BBB', offset: shift, laps: [PLAIN, b, PLAIN] }])

const LATER = change(0, { brake: 425 })
const FASTER = change(1, { slow: 160 })
const SOONER = change(2, { go: 1660 })

describe('the same lap half a sample apart', () => {
  // The sharpest case there is: whatever difference shows up is made by the sampling alone.
  it.each([0.03125, 0.0625, 0.125, 0.1875, 0.21875])('has no winner anywhere, %f s out of step', (shift) => {
    const c = duel(pair(PLAIN, PLAIN, 2 + shift), 'AAA', 'BBB')
    expect(c.winner).toBeNull()
    expect(c.zones.length).toBe(4)
    expect(c.zones.map((z) => z.winner)).toEqual([null, null, null, null])
    for (const z of c.zones) expect(Math.abs(z.gainS)).toBeLessThan(CORNER_CLOSE_S / 2)
    expect([...c.paint].every((p) => p === 0)).toBe(true)
    expect(headline(c, N).lead).toBe('Dead level')
  })
})

describe('the gap', () => {
  const c = duel(pair(LATER, SOONER, 1.37), 'AAA', 'BBB')
  it('ends exactly on the official difference', () => {
    expect(c.gap[c.gap.length - 1]).toBeCloseTo(c.b.timeS! - c.a.timeS!, 9)
    expect(c.diffS).toBe(c.b.timeS! - c.a.timeS!)
  })
  it('passes through the official sector gaps', () => {
    const at = (s: number) => c.gap[s / 5]
    expect(at(700)).toBeCloseTo(c.b.row.s1! - c.a.row.s1!, 9)
    expect(at(1400)).toBeCloseTo(c.b.row.s1! + c.b.row.s2! - c.a.row.s1! - c.a.row.s2!, 9)
  })
  it('is mirrored when the cars swap', () => {
    const r = compareLaps(c.b, c.a, CORNERS, SECTORS)
    expect(r.zones.map((z) => z.gainS.toFixed(6))).toEqual(c.zones.map((z) => (-z.gainS).toFixed(6)))
  })
})

describe('corners', () => {
  const c = duel(pair(LATER, PLAIN), 'AAA', 'BBB')
  it('touch, cover the lap, and add up to it', () => {
    expect(c.zones.map((z) => z.short)).toEqual(['Start', 'T1', 'T2', 'T3'])
    expect(c.zones[0].fromM).toBe(0)
    expect(c.zones[3].toM).toBe(LENGTH)
    c.zones.slice(1).forEach((z, i) => expect(z.fromM).toBe(c.zones[i].toM))
    expect(c.zones.reduce((m, z) => m + z.gainS, 0)).toBeCloseTo(c.diffS, 9)
  })
  it('begin where the first of the two cars slows', () => {
    // BBB brakes at 400 m, AAA at 425 m. One sample at that speed is 19 m.
    expect(Math.abs(c.zones[1].fromM - 400)).toBeLessThanOrEqual(20)
  })
  it('never offers more than three, biggest first', () => {
    const d = decisive(duel(pair(PLAIN, [{ ...PLAIN[0], slow: 70 }, { ...PLAIN[1], slow: 110 }, { ...PLAIN[2], slow: 55 }]), 'AAA', 'BBB'))
    expect(d.length).toBe(3)
    expect(Math.abs(d[0].gainS)).toBeGreaterThanOrEqual(Math.abs(d[1].gainS))
    expect(d.every((z) => z.winner === 0)).toBe(true)
  })
})

describe('reasons', () => {
  // The same drive at eight different moments between samples: the reason must not depend on luck.
  const shifts = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => 1 + k / 32)
  const zone = (a: Drive, i: number, shift: number) => duel(pair(a, PLAIN, shift), 'AAA', 'BBB').zones[i]

  it('calls a later braking point only when it is later', () => {
    for (const s of shifts) {
      const z = zone(change(0, { brake: 440 }), 1, s)
      expect(z.winner).toBe(0)
      expect(z.causes[0].kind).toBe('brake')
      expect(Math.abs(z.causes[0].by - 40)).toBeLessThanOrEqual(20)
      expect(cornerSentence(z, N)).toMatch(/^Braked about \d+\u00a0m later/)
    }
  })
  it('does not call a braking point inside the sampling limit', () => {
    const c = duel(pair(change(0, { brake: 440 }), PLAIN), 'AAA', 'BBB')
    const theirs = brakePoint(c.b, c.zones[1])!
    // The speeds still favour AAA, but the brake now comes on only 10 m later: less than one sample.
    const brake = c.a.brake.map((v, i) => (c.a.s[i] >= theirs + 10 && c.a.s[i] < 470 ? 1 : v))
    const z = compareLaps({ ...c.a, brake }, c.b, CORNERS, SECTORS).zones[1]
    expect(z.winner).toBe(0)
    expect(z.causes.map((k) => k.kind)).not.toContain('brake')
  })
  it('names speed through the middle', () => {
    for (const s of shifts) {
      const z = zone(change(1, { slow: 170 }), 2, s)
      const mid = z.causes.find((k) => k.kind === 'mid')!
      expect(mid.by).toBeGreaterThan(25)
      expect(mid.by).toBeLessThan(35)
      expect(z.causes.map((k) => k.kind)).not.toContain('brake')
    }
  })
  it('names an earlier throttle', () => {
    for (const s of shifts) {
      const z = zone(SOONER, 3, s)
      expect(z.causes.map((k) => k.kind)).toContain('throttle')
      expect(z.causes.map((k) => k.kind)).not.toContain('brake')
    }
  })
  it('does not credit the brakes when the winner lifted early and rolled', () => {
    const c = duel(pair(change(0, { brake: 440 }), PLAIN), 'AAA', 'BBB')
    const throttle = c.a.throttle.slice()
    for (let i = 0; i < throttle.length; i++) if (c.a.s[i] > 360 && c.a.s[i] < 440) throttle[i] = 0
    const r = compareLaps({ ...c.a, throttle }, c.b, CORNERS, SECTORS)
    expect(brakePoint(r.a, r.zones[1])! - brakePoint(r.b, r.zones[1])!).toBeGreaterThan(20)
    expect(r.zones[1].causes.map((k) => k.kind)).not.toContain('brake')
  })
  it('says when the other car simply let off', () => {
    const c = duel(pair(PLAIN, change(2, { slow: 72 })), 'AAA', 'BBB')
    // From 1760 m BBB rolls to the line and loses four tenths doing it.
    const rolls = (s: number) => Math.max(0, (s - 1760) / (LENGTH - 1760))
    const b = { ...c.b, throttle: c.b.throttle.map((v, i) => (rolls(c.b.s[i]) ? 0 : v)), time: c.b.time.map((v, i) => v + 0.4 * rolls(c.b.s[i])), timeS: c.b.timeS! + 0.4 }
    const z = compareLaps(c.a, b, CORNERS, SECTORS).zones[3]
    expect(z.causes.map((k) => k.kind)).toContain('lift')
    expect(cornerSentence({ ...z, causes: z.causes.filter((k) => k.kind === 'lift') }, N)).toBe('Birch came off the throttle on the way out.')
    expect(c.zones[3].causes.map((k) => k.kind)).not.toContain('lift')
  })
  it('gives no driving reason for a stop', () => {
    const c = duel(pair(PLAIN, PLAIN, 1.3, (lap) => (lap === 2 ? { pitIn: true } : {})), 'BBB', 'AAA')
    const z = { ...c.zones[3], winner: 0 as const }
    expect(z.pit).toBe(1)
    expect(z.causes).toEqual([])
    expect(cornerSentence(z, N)).toBe('Birch was coming into the pits here.')
  })
  it('says so when the traces show nothing', () => {
    expect(cornerSentence({ ...duel(pair(PLAIN, PLAIN), 'AAA', 'BBB').zones[1], causes: [] }, N)).toMatch(/no single clear reason/)
  })
})

describe('the headline', () => {
  it('gives the official difference and where it came from', () => {
    const c = duel(pair(FASTER, PLAIN), 'AAA', 'BBB')
    const h = headline(c, N)
    expect(`${h.lead} ${h.tail}`).toBe(`Ash by ${c.diffS.toFixed(3)} s`)
    expect(h.where).toContain(`at Turn 2: ${gainText(c.zones[2].gainS)}\u00a0s, by carrying more speed`)
  })
  it('names the other car when it won', () => {
    expect(headline(duel(pair(PLAIN, FASTER), 'AAA', 'BBB'), N).lead).toBe('Birch')
  })
  it('makes no claim about corners without speed data', () => {
    const e = makeDuel([{ code: 'AAA', offset: 0, laps: [PLAIN, PLAIN] }, { code: 'BBB', offset: 1, laps: [PLAIN, LATER], hasTelemetry: false }])
    const c = duel(e, 'AAA', 'BBB')
    expect(c.zones).toEqual([])
    expect(headline(c, N).where).toMatch(/no speed or pedal data/)
  })
})

describe('only what has been reached', () => {
  const e = makeDuel([{ code: 'AAA', offset: 0, laps: [PLAIN, PLAIN, LATER] }, { code: 'BBB', offset: 2, laps: [PLAIN, LATER, PLAIN] }])
  const start = (code: string, lap: number) => e.lapRow(code, lap)!.tStart
  it('stops both traces at the later car', () => {
    const until = start('BBB', 2) + 12
    const c = duel(e, 'AAA', 'BBB', 2, until)
    expect(c.complete).toBe(false)
    expect(c.official).toBe(false)
    expect(c.a.timeS).toBeNull()
    expect(c.reachedM).toBeLessThanOrEqual(e.pos('BBB', until, {} as PosSample)!.s)
    expect([...c.gap].filter((g, i) => c.a.s[i] > c.reachedM && !Number.isNaN(g))).toEqual([])
    expect(c.zones.every((z) => z.toM <= c.reachedM)).toBe(true)
  })
  it('offers no lap that either car has yet to start', () => {
    const t = start('AAA', 3) + 0.5
    expect(lapsFor(e, 'AAA', 'BBB', t)).toEqual([1, 2])
    expect(traceLap(e, 'BBB', 3, t)).toBeNull()
  })
  it('opens on the lap before when this one has only begun', () => {
    expect(newestLap(e, 'AAA', 'BBB', start('BBB', 3) + 1)).toBe(2)
    expect(newestLap(e, 'AAA', 'BBB', start('BBB', 3) + 20)).toBe(3)
  })
  it('opens against the car ahead, or the one behind for the leader', () => {
    const t = start('BBB', 2) + 15
    expect(opening(e, 'BBB', t)).toEqual({ rival: 'AAA', lap: 2, vs: 2 })
    expect(opening(e, 'AAA', t)).toEqual({ rival: 'BBB', lap: 2, vs: 2 })
    expect(opening(e, 'AAA', -1)).toBeNull()
  })
  it('does not take a later lap from a shared link', () => {
    const t = start('BBB', 2) + 15
    expect(parsePick(e, 'AAA', t, new URLSearchParams('duel=BBB&dlap=3'))).toEqual({ rival: 'BBB', lap: 2, vs: 2 })
    expect(parsePick(e, 'AAA', t, new URLSearchParams('duel=AAA&dlap=3&dvs=2'))).toEqual({ rival: 'AAA', lap: 2, vs: 1 })
    expect(parsePick(e, 'AAA', t, new URLSearchParams('duel=nobody'))).toEqual(opening(e, 'AAA', t))
  })
  it('reads back what it writes', () => {
    for (const p of [{ rival: 'BBB', lap: 2, vs: 2 }, { rival: 'AAA', lap: 3, vs: 1 }]) {
      expect(parsePick(e, 'AAA', LATE, writePick(new URLSearchParams('view=map'), p, 'AAA'))).toEqual(p)
    }
    expect(writePick(new URLSearchParams('view=map&duel=BBB&dlap=2'), null, 'AAA').toString()).toBe('view=map')
  })
  it('finds the best earlier lap only among finished ones', () => {
    expect(bestBefore(e, 'BBB', 3, LATE)).toBe(2)
    expect(bestBefore(e, 'BBB', 3, start('BBB', 2) + 5)).toBeNull()
  })
})

describe('an uneven comparison', () => {
  const says = (row: Script['row'], extra = {}, lap = 2) => {
    const e = makeDuel([{ code: 'AAA', offset: 0, laps: [PLAIN, PLAIN], row }, { code: 'BBB', offset: 9, laps: [PLAIN, PLAIN] }], extra)
    return caveats(e, duel(e, 'AAA', 'BBB', lap), N, (c) => c, LATE)
  }
  it('is silent about an even one', () => expect(says(undefined)).toEqual([]))
  it('names different tyres', () => expect(says(() => ({ compound: 'SOFT' }))[0]).toEqual({ level: 'unfair', text: 'Different tyres: Ash on soft, Birch on medium.' }))
  it('weighs tyre age', () => {
    expect(says(() => ({ tyreAge: 1 }))[0]).toEqual({ level: 'note', text: 'Ash had tyres 5 laps newer.' })
    expect(says(() => ({ tyreAge: 26 }))[0]).toEqual({ level: 'unfair', text: 'Birch had tyres 20 laps newer.' })
  })
  it('names a lap out of the pits', () => expect(says((lap) => ({ pitOut: lap === 2 }))[0].text).toBe('Ash came out of the pits on this lap.'))
  it('names flags and lap 1', () => {
    expect(says(undefined, { status: [{ t0: 0, t1: LATE, status: 'sc' }] })[0].text).toBe('Part of this was driven under the safety car.')
    expect(says(undefined, {}, 1)[0].text).toMatch(/standing start/)
  })
})

describe('both cars on one clock', () => {
  const c = duel(pair(LATER, PLAIN), 'AAA', 'BBB')
  const twin = createTwin(pair(LATER, PLAIN), c, ['AAA', 'BBB'])
  it('leave the line together and finish the official gap apart', () => {
    expect(twin.at(0, 0)).toBe(0)
    expect(twin.at(1, 0)).toBe(0)
    expect(twin.timeOf(1, LENGTH) - twin.timeOf(0, LENGTH)).toBeCloseTo(c.diffS, 9)
  })
  it('can start level at a corner', () => {
    twin.levelAt(400)
    expect(twin.timeOf(1, 400)).toBeCloseTo(twin.timeOf(0, 400), 9)
    twin.levelAt(null)
  })
})

describe('colours', () => {
  it('keeps team-mates apart for every kind of sight', () => {
    for (const c of ['#00d2be', '#e10600', '#1e41ff', '#ff8700', '#ffffff', '#ffd700', '#8f0000', '#006f62', '#f596c8']) {
      const rival = rivalColor(c, c)
      expect(rival).not.toBe(c)
      expect(apart(c, rival)).toBeGreaterThan(0.12)
    }
  })
  it('keeps the team colour when it is already clear', () => expect(rivalColor('#00d2be', '#e10600').toLowerCase()).not.toMatch(/ff9b52|6cb2ff|ff86c8|f2f5f7/))
})
