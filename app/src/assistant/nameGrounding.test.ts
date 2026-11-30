import { describe, it, expect } from 'vitest'
import fixture from './entities/__fixtures__/assistant_entities.json'
import { findUngroundedNames, type NameSources } from './nameGrounding'
import type { FactCard } from './honesty/checker'
import type { EntityRow } from './listValues'
import { demoCards } from './core/testKit'
import { toCheckerCard } from './cards/project'

const entities = fixture as unknown as EntityRow[]

// The Bahrain 2024 cards from the failed run: race.fastest_lap by VER, lap 39, 1:32.608; race.winner VER.
const fastest: FactCard = {
  id: 'race.fastest_lap:2024_1',
  metric: 'fastest_valid_lap_time_s',
  value: 92.608,
  scope: { season: 2024, race_id: '2024_1', driver_id: 'VER', constructor_id: 'red_bull_racing', lap: 39 },
  display: 'VER, 1:32.608 on lap 39 (fastest valid timed lap; deleted laps are not counted)',
}
const winner: FactCard = {
  id: 'race.winner:2024_1',
  metric: 'race_winner',
  value: 'VER',
  scope: { season: 2024, race_id: '2024_1', driver_id: 'VER', constructor_id: 'red_bull_racing' },
}
const src = (over: Partial<NameSources> = {}): NameSources => ({ cards: [fastest, winner], texts: ['Who drove the fastest lap at Bahrain 2024?'], entities, ...over })
const names = (answer: string, over: Partial<NameSources> = {}) => findUngroundedNames(answer, src(over)).map((n) => n.text)

describe('findUngroundedNames: the Hamilton / VER failure', () => {
  it('flags Lewis Hamilton when the card says VER, with the card driver in the note', () => {
    const bad = findUngroundedNames('The fastest lap at Bahrain 2024 was set by **Lewis Hamilton**.', src())
    expect(bad).toHaveLength(1)
    expect(bad[0]).toMatchObject({ text: 'Lewis Hamilton', entity: 'Lewis Hamilton', cardSays: ['VER'] })
    expect(bad[0].note).toBe('Names Lewis Hamilton, but the card says VER')
  })
  it('flags the surname, the first name, the nickname and the code alone', () => {
    for (const w of ['Hamilton', 'Lewis', 'Sir Lewis', 'HAM']) expect(names(`It was ${w}, on lap 39.`)).toEqual([w])
  })
  it('flags a wrong team when the cards name a team', () => {
    expect(names('Verstappen drove for Ferrari that day.')).toEqual(['Ferrari'])
  })
})

describe('findUngroundedNames: legitimate mentions pass', () => {
  it.each([
    'The fastest lap at Bahrain 2024 was set by **Max Verstappen** (VER) on lap 39.',
    'Verstappen set it. Max also won the race.',
    'VER, in 1:32.608.',
    'Verstappen, driving for Red Bull, set the fastest lap [card race.fastest_lap:2024_1].',
    'Red Bull Racing took the win, and the fastest lap, with Mad Max.',
    "Verstappen's fastest lap came on lap 39.",
  ])('%s', (answer) => {
    expect(names(answer)).toEqual([])
  })
  it('accented and unaccented names are one entity', () => {
    const per: FactCard = { id: 'race.result:2024_1:PER', metric: 'finish_position', value: 2, scope: { race_id: '2024_1', driver_id: 'PER', constructor_id: 'red_bull_racing' } }
    for (const w of ['Pérez', 'Perez', 'Sergio Pérez', 'Sergio Perez', 'Checo', 'PER']) expect(names(`${w} finished second.`, { cards: [per] })).toEqual([])
    const hul: FactCard = { id: 'race.result:2024_1:HUL', metric: 'finish_position', value: 7, scope: { race_id: '2024_1', driver_id: 'HUL', constructor_id: 'haas_f1_team' } }
    for (const w of ['Hülkenberg', 'Hulkenberg', 'HÜLKENBERG']) expect(names(`${w} finished seventh.`, { cards: [hul] })).toEqual([])
    // and an accented wrong name is still caught
    expect(names('Pérez finished seventh.', { cards: [hul] })).toEqual(['Pérez'])
  })
  it('a teammate answer may name the card driver and the teammate (vs field, display text)', () => {
    const gap = demoCards.find((c) => c.id === 'race.teammate_gap:2024_1:VER')!
    const card = toCheckerCard(gap)
    const mate = String(card.teammate_id ?? /\bvs ([A-Z]{3})\b/.exec(String(card.display))?.[1])
    expect(mate).toMatch(/^[A-Z]{3}$/)
    const mateName = entities.find((e) => e.domain === 'driver' && e.code === mate)!.display.replace(/ \(.*/, '')
    expect(names(`Verstappen was faster than his teammate ${mateName}.`, { cards: [card], texts: [] })).toEqual([])
    // a third driver is not the teammate
    expect(names('Verstappen was faster than Hamilton.', { cards: [card], texts: [] })).toEqual(['Hamilton'])
  })
  it('names inside bracketed citations and id tokens are ids, not prose', () => {
    expect(names('Set by VER [card race.result:2024_1:HAM] and race.result:2024_1:HAM.')).toEqual([])
  })
  it('an ordinary word is not a name: lowercase "max", the alias Max alone, a lowercase surname', () => {
    expect(names('The max speed was not recorded.', { cards: [{ ...fastest, scope: { race_id: '2024_1', driver_id: 'HAM' }, display: 'HAM, 1:32.608' }] })).toEqual([])
  })
})

describe('findUngroundedNames: a driver the question names that no card has', () => {
  const q = { texts: ['Did Hamilton set the fastest lap at Bahrain 2024?'] }
  it('may be named while saying the cards do not cover him', () => {
    expect(names('The cards show VER, not Hamilton, with the fastest lap.', q)).toEqual([])
    expect(names('I have no card for Hamilton here; the fastest lap was VER.', q)).toEqual([])
    expect(names("Hamilton didn't set it; Verstappen did.", q)).toEqual([])
  })
  it('is flagged when the answer states him as fact', () => {
    expect(names('Yes, Hamilton set the fastest lap.', q)).toEqual(['Hamilton'])
  })
  it('an unprompted name is flagged even in a sentence that negates something else', () => {
    expect(names('Leclerc was not close; Hamilton set it.', { texts: ['Who set the fastest lap?'] })).toEqual(['Leclerc', 'Hamilton'])
  })
})

describe('findUngroundedNames: when it does not apply', () => {
  it('with no entity table the check is off', () => {
    expect(names('Lewis Hamilton', { entities: [] })).toEqual([])
    expect(names('Lewis Hamilton', { entities: undefined })).toEqual([])
  })
  it('with no driver card there is nothing to contradict (explain answers use example names)', () => {
    const page: FactCard = { id: 'season.cars:2024', metric: 'x', value: 1, scope: { season: 2024 } }
    expect(names('The Rating page compares drivers such as Hamilton and Verstappen.', { cards: [page] })).toEqual([])
  })
  it('card scopes carry the season\'s team name, not the entity code: "Red Bull Racing", "RB", "Alfa Romeo"', () => {
    const rb: FactCard = { id: 'race.result:2024_1:TSU', metric: 'finish_position', value: 9, scope: { race_id: '2024_1', driver_id: 'TSU', constructor_id: 'RB' } }
    expect(names('Tsunoda drove for Racing Bulls, formerly AlphaTauri and Toro Rosso.', { cards: [rb], texts: [] })).toEqual([])
    expect(names('Tsunoda drove for Ferrari.', { cards: [rb], texts: [] })).toEqual(['Ferrari'])
    const rbr = { ...fastest, scope: { ...fastest.scope, constructor_id: 'Red Bull Racing' } }
    expect(names('Verstappen (Red Bull) set it.', { cards: [rbr] })).toEqual([])
  })
  it('a team is checked only against teams: a driver-only card does not make Red Bull wrong', () => {
    const per: FactCard = { id: 'race.driver_form:2024_1:VER', metric: 'x', value: 1, scope: { race_id: '2024_1', driver_id: 'VER' } }
    expect(names('Verstappen, for Red Bull, led.', { cards: [per] })).toEqual([])
    expect(names('Hamilton, for Red Bull, led.', { cards: [per] })).toEqual(['Hamilton'])
  })
  it('an ambiguous alias passes when any entity it could mean is supported', () => {
    const row = (code: string, display: string): EntityRow => ({ domain: 'driver', code, display, aliases: ['Kimi'], seasons: [], parent_code: null, extra: {} })
    const two = [row('RAI', 'Kimi Räikkönen (RAI)'), row('ANT', 'Andrea Kimi Antonelli (ANT)')]
    const ant: FactCard = { id: 'race.result:2025_1:ANT', metric: 'finish_position', value: 4, scope: { race_id: '2025_1', driver_id: 'ANT' } }
    expect(names('Kimi finished fourth.', { cards: [ant], texts: [], entities: two })).toEqual([])
    expect(names('Kimi finished fourth.', { cards: [{ ...ant, scope: { driver_id: 'HAM' } }], texts: [], entities: [...two, ...entities] })).toEqual(['Kimi'])
  })
  it('query_data rows that carry driver codes support those drivers', () => {
    const rows = { rows: [{ driver_id: 'HAM', value: 3 }] }
    expect(names('Hamilton had three.', { cards: [], results: [rows], texts: [] })).toEqual([])
    expect(names('Leclerc had three.', { cards: [], results: [rows], texts: [] })).toEqual(['Leclerc'])
  })
})


describe('findUngroundedNames: case, accents, possessive and plural s', () => {
  it.each(['max verstappens', 'Max Verstappen\'s', 'Max Verstappen\u2019s', 'verstappens', 'VERSTAPPEN', 'MAX VERSTAPPEN', 'Verstappen\'s', 'verstappen'])('%s is Verstappen: no flag', (w) => {
    expect(names(`${w} fastest lap came on lap 39.`)).toEqual([])
  })
  it('lower case or possessive Hamilton is still the wrong driver', () => {
    expect(names("hamilton's lap was the fastest.")).toEqual(["hamilton's".slice(0, 8)])
    expect(names('lewis hamiltons lap.')).toEqual(['lewis hamilton'])
  })
  it('accented, lower case and possessive together', () => {
    const per: FactCard = { id: 'race.result:2024_1:PER', metric: 'finish_position', value: 2, scope: { race_id: '2024_1', driver_id: 'PER' } }
    for (const w of ["pérez's", 'sergio perezs', 'PÉREZ']) expect(names(`${w} finish was second.`, { cards: [per] })).toEqual([])
  })
  it('a short alias in lower case is still prose ("max speed"), a capitalised one is the name', () => {
    const ham: FactCard = { id: 'race.result:2024_1:HAM', metric: 'finish_position', value: 2, scope: { race_id: '2024_1', driver_id: 'HAM' } }
    expect(names('The lando of the road.', { cards: [ham], texts: [] })).toEqual([])
    expect(names('Lando led.', { cards: [ham], texts: [] })).toEqual(['Lando'])
  })
})

describe('findUngroundedNames: the question names one race, the cards are for another', () => {
  const japan: FactCard = { id: 'race.winner:2024_4', metric: 'race_winner', value: 'VER', scope: { season: 2024, race_id: '2024_4', driver_id: 'VER' } }
  const q = ['Who won at Bahrain 2024?']
  const bad = (answer: string, cards: FactCard[], texts = q) => findUngroundedNames(answer, { cards, texts, entities }).filter((n) => n.kind === 'race')
  it('flags a cited card of another race, with the race names in the note', () => {
    const r = bad('VER won [card race.winner:2024_4].', [japan])
    expect(r).toHaveLength(1)
    expect(r[0].text).toBe('race.winner:2024_4')
    expect(r[0].note).toBe('Asked about Bahrain Grand Prix 2024, but the cards are for 2024_4 Japanese Grand Prix')
  })
  it('passes the right race, cited or not, and an uncited extra card when one for the asked race is there too', () => {
    expect(bad('VER won [card race.winner:2024_1].', [winner])).toEqual([])
    expect(bad('VER won.', [winner])).toEqual([])
    expect(bad('VER won.', [winner, japan])).toEqual([])
  })
  it('flags the whole answer (nothing to strike) when every race card is another race and none is cited', () => {
    const r = bad('VER won.', [japan])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ text: '', cardSays: ['2024_4'], note: 'Asked about Bahrain Grand Prix 2024, but the cards are for 2024_4 Japanese Grand Prix' })
  })
  it('does not flag an uncited answer that also rests on a query result', () => {
    expect(findUngroundedNames('VER led.', { cards: [japan], results: [{ rows: [] }], texts: q, entities }).filter((n) => n.kind === 'race')).toEqual([])
  })
  it('stays quiet when the question does not resolve to exactly one race', () => {
    expect(bad('VER won [card race.winner:2024_4].', [japan], ['Who won in 2024?'])).toEqual([])
    expect(bad('VER won [card race.winner:2024_4].', [japan], ['Who won at Bahrain?'])).toEqual([])
    expect(bad('VER won [card race.winner:2024_4].', [japan], ['Bahrain 2024 or Japan 2024, who won?'])).toEqual([])
    expect(bad('VER won [card race.winner:2024_4].', [japan], ['Compare 2023 and 2024 Bahrain'])).toEqual([])
  })
  it('a season-wide card (no race_id) is never a wrong race', () => {
    const season: FactCard = { id: 'season.x:2024:VER', metric: 'm', value: 1, scope: { season: 2024, driver_id: 'VER' } }
    expect(bad('VER [card season.x:2024:VER].', [season])).toEqual([])
  })
})

describe('a name the card does not give, written beside its citation or code', () => {
  const nor: FactCard = { id: 'race.fastest_lap:2023_20', metric: 'fastest_valid_lap_time_s', value: 73.4, scope: { race_id: '2023_20', driver_id: 'NOR' } }
  const win: FactCard = { id: 'race.winner:2023_20', metric: 'race_winner', value: 'VER', scope: { race_id: '2023_20', driver_id: 'VER', constructor_id: 'red_bull_racing' } }
  const both = { cards: [win, nor], texts: ['Who won the 2023 S\u00e3o Paulo Grand Prix?'] }

  it('a driver written as another driver\u2019s code, even when a card supports both (a real run)', () => {
    expect(names('The winner is Lando Norris (VER) [race.winner:2023_20].', both)).toEqual(['Lando Norris'])
    expect(names('The winner is VER (**Lando Norris**).', both)).toEqual(['Lando Norris'])
  })
  it('a winner card cited for a name the entity table does not hold (a real run)', () => {
    const bad = findUngroundedNames('The winner was **V.\u202fVerde** (Verde\u202fTeam)\u3010race.winner:2023_20\u3011.', src(both))
    expect(bad.map((b) => b.note)).toEqual(['Cites the race winner card without naming its winner, VER'])
  })
  it.each([
    'The winner was Max Verstappen (VER) [race.winner:2023_20].',
    'VER won [card race.winner:2023_20].',
    'Red Bull took the win [card race.winner:2023_20].',
    'Max Verstappen won; Lando Norris (NOR) set the fastest lap [card race.winner:2023_20].',
    'Verstappen beat Norris (NOR) [card race.winner:2023_20].',
  ])('passes: %s', (answer) => {
    expect(names(answer, both)).toEqual([])
  })
})
