import { describe, it, expect } from 'vitest'
import { fasterSlower, fmtSignedSeconds, fmtPct, ordinal, plural, joinNames, teamName, fmtSeconds } from './format'
import { pickLeader, rankBy, shareOf, fanDefaultRace } from './leader'
import { signTone } from './tone'

describe('format', () => {
  it('words a time difference', () => {
    expect(fasterSlower(-0.318)).toBe('0.32s faster')
    expect(fasterSlower(0.318, 2, 'a lap')).toBe('0.32s a lap slower')
    expect(fasterSlower(0.001)).toBe('level')
    expect(fasterSlower(-0.004)).toBe('level')
  })
  it('signs seconds with a true minus and never shows -0', () => {
    expect(fmtSignedSeconds(-0.318)).toBe('−0.32s')
    expect(fmtSignedSeconds(0.318)).toBe('+0.32s')
    expect(fmtSignedSeconds(-0.001)).toBe('0.00s')
    expect(fmtSeconds(-1.5, 1)).toBe('1.5s')
  })
  it('formats shares, ordinals, plurals and lists', () => {
    expect(fmtPct(0.423)).toBe('42%')
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st'])
    expect(plural(1, 'race')).toBe('1 race')
    expect(plural(3, 'race')).toBe('3 races')
    expect(plural(2, 'safety car', 'safety cars')).toBe('2 safety cars')
    expect(joinNames([])).toBe('')
    expect(joinNames(['A'])).toBe('A')
    expect(joinNames(['A', 'B'])).toBe('A and B')
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C')
  })
  it('names teams', () => {
    expect(teamName('red_bull')).toBe('Red Bull')
    expect(teamName('mclaren')).toBe('McLaren')
    expect(teamName('some_new_team')).toBe('Some New Team')
  })
})

describe('takeaway', () => {
  type R = { id: string; v: number | null; n: number }
  const v = (r: R) => r.v
  it('ranks best-first and drops missing values', () => {
    const rows: R[] = [{ id: 'a', v: 2, n: 5 }, { id: 'b', v: null, n: 5 }, { id: 'c', v: 1, n: 5 }, { id: 'd', v: NaN, n: 5 }]
    expect(rankBy(rows, v, 'lower').map((r) => r.id)).toEqual(['c', 'a'])
    expect(rankBy(rows, v, 'higher').map((r) => r.id)).toEqual(['a', 'c'])
  })
  it('handles empty input', () => {
    expect(pickLeader<R>([], v, { better: 'lower' })).toEqual({ kind: 'empty', excluded: 0 })
    expect(pickLeader<R>([{ id: 'a', v: null, n: 1 }], v, { better: 'lower' }).kind).toBe('empty')
  })
  it('reports thin when no row is eligible', () => {
    const out = pickLeader<R>([{ id: 'a', v: 1, n: 1 }, { id: 'b', v: 0.5, n: 2 }], v, { better: 'lower', eligible: (r) => r.n >= 3 })
    expect(out).toMatchObject({ kind: 'thin', excluded: 2 })
    if (out.kind === 'thin') expect(out.best.id).toBe('b')
  })
  it('finds a single eligible leader', () => {
    const out = pickLeader<R>([{ id: 'a', v: 1, n: 5 }, { id: 'b', v: 0.5, n: 1 }], v, { better: 'lower', eligible: (r) => r.n >= 3 })
    expect(out).toMatchObject({ kind: 'single', excluded: 1 })
  })
  it('detects ties within tolerance', () => {
    const out = pickLeader<R>([{ id: 'a', v: 1.0, n: 5 }, { id: 'b', v: 1.004, n: 5 }, { id: 'c', v: 2, n: 5 }], v, { better: 'lower', tieWithin: 0.005 })
    expect(out.kind).toBe('tie')
    if (out.kind === 'tie') expect(out.tied.map((r) => r.id)).toEqual(['a', 'b'])
  })
  it('gives a clear leader and the margin to second', () => {
    const out = pickLeader<R>([{ id: 'a', v: 3, n: 5 }, { id: 'b', v: 5, n: 5 }, { id: 'c', v: 4, n: 5 }], v, { better: 'higher' })
    expect(out.kind).toBe('clear')
    if (out.kind === 'clear') {
      expect(out.leader.id).toBe('b')
      expect(out.runnerUp.id).toBe('c')
      expect(out.margin).toBe(1)
    }
  })
  it('computes shares', () => {
    expect(shareOf([], () => true)).toBeNull()
    expect(shareOf([1, 2, 3, 4], (x) => x > 2)).toBe(0.5)
  })
})

describe('signTone', () => {
  it('maps sign to good or bad by direction, with a deadband', () => {
    expect(signTone(-0.2, 'lower')).toBe('good')
    expect(signTone(0.2, 'lower')).toBe('bad')
    expect(signTone(0.2, 'higher')).toBe('good')
    expect(signTone(0.01, 'lower', 0.05)).toBe('neutral')
    expect(signTone(NaN, 'lower')).toBe('neutral')
  })
})

describe('fanDefaultRace', () => {
  const opts = [{ value: '2025_1' }, { value: '2025_2' }]
  it('keeps an explicit choice and Engineer behaviour', () => {
    expect(fanDefaultRace('2025_1', opts, true)).toBe('2025_1')
    expect(fanDefaultRace('', opts, false)).toBe('')
  })
  it('picks the latest race in Fan view, or nothing while options load', () => {
    expect(fanDefaultRace('', opts, true)).toBe('2025_2')
    expect(fanDefaultRace('', [], true)).toBe('')
  })
})
