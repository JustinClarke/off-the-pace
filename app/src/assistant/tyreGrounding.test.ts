import { describe, it, expect } from 'vitest'
import { compoundsIn, findUngroundedTyres, stopCountsIn, type TyreSources } from './tyreGrounding'
import { demoCards } from './core/testKit'

const ver = demoCards.find((c) => c.id === 'driver_race.pit_stops:2024_1:VER')! // 2 stops (laps 17, 37); SOFT-HARD-SOFT
const src = (over: Partial<TyreSources> = {}): TyreSources => ({ cards: [ver], ...over })
const bad = (answer: string, over: Partial<TyreSources> = {}) => findUngroundedTyres(answer, src(over)).map((x) => x.kind)
const compounds = (s: string) => compoundsIn(s).map((c) => c.compound)

describe('compoundsIn', () => {
  it.each([
    ['soft, medium and hard tyres', ['SOFT', 'MEDIUM', 'HARD']],
    ['Soft → Hard → Soft', ['SOFT', 'HARD', 'SOFT']],
    ['SOFT‑HARD‑SOFT', ['SOFT', 'HARD', 'SOFT']],
    ['**Soft** → **Medium**', ['SOFT', 'MEDIUM']],
    ['a hard compound', ['HARD']],
    ['he ran the mediums', ['MEDIUM']],
    ['then switched to hard.', ['HARD']],
    ['on intermediates in the rain', ['INTERMEDIATE']],
    ['Compound: Medium', ['MEDIUM']],
    ['starting on the soft, then the hard', ['SOFT', 'HARD']],
  ])('%s', (text, want) => {
    expect(compounds(text)).toEqual(want)
  })
  it.each(['It is hard to say.', 'A wet race is hard on everyone.', 'That is a medium-sized gap.', 'The data makes it hard for me to tell.', 'Software is not a tyre.'])(
    'reads no tyre in: %s',
    (text) => {
      expect(compounds(text)).toEqual([])
    },
  )
})

describe('stopCountsIn', () => {
  it.each([
    ['a three-stop race', [3]],
    ['3 stops', [3]],
    ['two pit stops', [2]],
    ['a one‑stopper', [1]],
    ['he pitted twice', [2]],
    ['stopped 3 times', [3]],
    ['Number of pit stops: 3', [3]],
  ])('%s', (text, want) => {
    expect(stopCountsIn(text).map((c) => c.count)).toEqual(want)
  })
  it.each(['the lap 37 stop', 'his second stop was on lap 37', 'no one stopped him', '28 stops across the season'])('no count in: %s', (text) => {
    expect(stopCountsIn(text)).toEqual([])
  })
})

describe('findUngroundedTyres', () => {
  it('passes what the card says', () => {
    for (const a of ['2 stops, on soft, hard and soft tyres.', 'A two-stop race: SOFT → HARD → SOFT.', 'He ran soft-hard, then pitted twice.']) expect(bad(a), a).toEqual([])
  })
  it('flags a compound, an order and a count the card does not give', () => {
    expect(bad('He used the medium tyre.')).toEqual(['compound'])
    expect(bad('The order was hard-soft-soft.')).toEqual(['sequence'])
    expect(bad('It was a three-stop race.')).toEqual(['stops'])
  })
  it('flags both when there is no pit card at all', () => {
    const winner = demoCards.find((c) => c.id.startsWith('race.cautions'))!
    expect(bad('A one-stop race on the hard tyre.', { cards: [winner] })).toEqual(['stops', 'compound'])
  })
  it('a held card supports no figure, only the tyre it is about', () => {
    expect(bad('He used soft tyres.', { cards: [{ ...ver, status: 'held' }] })).toEqual(['compound'])
    const survival = demoCards.find((c) => c.id === 'tyre_cliff_survival.profile:2024_1:HARD')!
    expect(bad('The hard tyre figure is not available.', { cards: [survival] })).toEqual([])
    expect(bad('It lasts for a one-stop on the hard tyre.', { cards: [survival] })).toEqual(['stops'])
  })
  it('a card id in a citation is not prose', () => {
    expect(bad('Held [card tyre_cliff_survival.profile:2024_1:MEDIUM].')).toEqual([])
  })
  it('a typed compound or count is excused only where it is negated', () => {
    const question = 'Was it a three-stop on mediums?'
    expect(bad('It was not a three-stop, and there was no stint on mediums.', { question })).toEqual([])
    expect(bad('Yes, a three-stop.', { question })).toEqual(['stops'])
  })
  it('an earlier shown answer and a query result are sources', () => {
    expect(bad('He used mediums.', { cards: [], texts: ['He was on mediums.'] })).toEqual([])
    expect(bad('He used mediums.', { cards: [], results: [{ rows: [{ compound: 'MEDIUM', value: 3 }] }] })).toEqual([])
    expect(bad('A three-stop race.', { cards: [], results: [{ rows: [{ driver_id: 'VER', value: 3 }] }] })).toEqual([])
  })
})
