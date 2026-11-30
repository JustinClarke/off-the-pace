import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AnswerView, { pieces } from './AnswerView'
import { card } from './testKit'
import entities from '../entities/__fixtures__/assistant_entities.json'
import type { EntityRow } from '../listValues'
import type { Card } from '../cards/card.types'

const wrap = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)
const sourcesOf = (cards: Card[], results: unknown[] = []) => ({ cards, results, texts: ['question'] })
const chip = (name: RegExp) => screen.getByRole('button', { name })
const answerText = () => screen.getByTestId('answer-text')

/** The parts back as the answer: a chip's unit is part of the text it covers. */
const joined = (parts: ReturnType<typeof pieces>['parts']) => parts.map((p) => p.text + (p.kind === 'chip' ? p.tail : '')).join('')

describe('AnswerView render-time grounding', () => {
  const corner = card('corner_phase.season:2024:NOR:braking') // computed, links to /drivers/corner-skill?season=2024
  const gap = card('race.teammate_gap:2024_1:VER')

  it('a matched number is an inline button marked with its kind, with no box around it', () => {
    wrap(<AnswerView answer="NOR gained 0.0413 s in braking." sources={sourcesOf([corner])} />)
    const c = chip(/^0\.0413 s, calculated/)
    expect(c.tagName).toBe('SPAN')
    expect(c.getAttribute('data-mark')).toBe('calculated')
    // the unit stays inside the chip, so it cannot wrap away from its number
    expect(c.textContent).toBe('0.0413 scalc.')
    expect(c.className).toContain('whitespace-nowrap')
    expect(screen.getByTestId('mark-legend').textContent).toContain('= calculated')
    expect(screen.queryByTestId('checker-notice')).toBeNull()
  })

  it('click, Enter and Space open and close the source panel, which links to the card page and shows no ids or codes', () => {
    wrap(<AnswerView answer="NOR gained 0.0413 s in braking." sources={sourcesOf([corner])} />)
    expect(screen.queryByTestId('chip-details')).toBeNull()
    fireEvent.click(chip(/^0\.0413/))
    const d = screen.getByTestId('chip-details')
    expect(chip(/^0\.0413/).getAttribute('aria-expanded')).toBe('true')
    const link = within(d).getByRole('link', { name: 'Open the page that explains it' })
    expect(link.getAttribute('href')).toContain('/drivers/corner-skill')
    expect(link.getAttribute('href')).toContain('season=2024')
    expect(d.textContent).toContain('294 corner samples')
    expect(d.textContent).toContain('0.03')
    expect(d.textContent).not.toContain(corner.id)
    expect(d.textContent).not.toContain('label_version')
    fireEvent.keyDown(chip(/^0\.0413/), { key: 'Enter' })
    expect(screen.queryByTestId('chip-details')).toBeNull()
    fireEvent.keyDown(chip(/^0\.0413/), { key: ' ' })
    expect(screen.getByTestId('chip-details')).toBeTruthy()
  })

  it('an unmatched number is struck through and explained once in the notice, with no prose inside the sentence', () => {
    wrap(<AnswerView answer="NOR gained 0.0413 s and 9.87 s over 9.87 laps." sources={sourcesOf([corner])} />)
    const struck = screen.getAllByTestId('struck-number')[0]
    expect(struck.tagName).toBe('DEL')
    expect(struck.textContent).toBe('9.87')
    expect(answerText().textContent).toBe('NOR gained 0.0413 scalc. and 9.87 s over 9.87 laps.')
    const flags = screen.getAllByTestId('flag-number')
    expect(flags).toHaveLength(1)
    expect(flags[0].textContent).toBe('Crossed out: 9.87. This number doesn\u2019t match any of our data.')
    expect(struck.getAttribute('aria-describedby')).toBe(screen.getByTestId('checker-notice').id)
  })

  it('a card with no page link still gives a source panel, without a link', () => {
    wrap(<AnswerView answer="VER was 0.62 s a lap faster over 46 laps." sources={sourcesOf([gap])} />)
    fireEvent.click(chip(/^0\.62/))
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByTestId('struck-number')).toBeNull()
  })

  it('modelled cards are hatched and marked est.; the panel carries the estimate note', () => {
    const modelled: Card = { ...corner, id: 'corner_phase.season:2024:NOR:modelled', label: 'modelled' }
    wrap(<AnswerView answer="About 0.0413 s." sources={sourcesOf([modelled])} />)
    const c = chip(/0\.0413 s, estimate/)
    expect(c.getAttribute('style') ?? '').toContain('repeating-linear-gradient')
    expect(c.textContent).toContain('est.')
    expect(c.textContent).not.toContain('modelled')
    fireEvent.click(c)
    expect(screen.getByTestId('chip-details').textContent).toContain('Estimate')
  })

  it('when two cards hold the same number, an estimate is never labelled as measured, and a cited card wins', () => {
    const measured: Card = { ...corner, id: 'corner_phase.season:2024:NOR:m', label: 'measured' }
    const modelled: Card = { ...corner, id: 'corner_phase.season:2024:NOR:e', label: 'modelled' }
    const { unmount } = wrap(<AnswerView answer="About 0.0413 s." sources={sourcesOf([measured, modelled])} />)
    expect(chip(/^0\.0413/).getAttribute('data-mark')).toBe('estimate')
    unmount()
    wrap(<AnswerView answer={`About 0.0413 s [card ${measured.id}].`} sources={sourcesOf([measured, modelled])} />)
    expect(chip(/^0\.0413/).getAttribute('data-mark')).toBe('measured')
  })

  it('a number from a query result is marked calculated and its panel says it is a plain count', () => {
    wrap(<AnswerView answer="VER ran 31 stints." sources={sourcesOf([], [{ rows: [{ driver_id: 'VER', value: 31, n: 31 }] }])} />)
    fireEvent.click(chip(/^31 stints?, calculated|^31, calculated/))
    expect(screen.getByTestId('chip-details').textContent).toContain('plain count or average')
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByTestId('struck-number')).toBeNull()
  })

  it('a held card backs no chip and is no source: it is explained once, in plain words', () => {
    const held = [card('pit_strategy.verdict:2024_1:VER:1'), card('pit_strategy.verdict:2024_1:VER:2'), card('pit_strategy.optimal_lap:2024_1:VER:1')]
    wrap(<AnswerView answer="It was 33.9 % within 2 laps [card pit_strategy.verdict:2024_1:VER:1]." sources={sourcesOf(held)} heldKinds={['pit_strategy.verdict']} />)
    expect(screen.queryByTestId('number-chip')).toBeNull()
    expect(screen.queryByTestId('sources')).toBeNull()
    expect(screen.getAllByTestId('struck-number').map((e) => e.textContent)).toEqual(['33.9', '2'])
    const note = screen.getByTestId('held-note')
    expect(note.querySelectorAll('p')).toHaveLength(2) // the heading and one line for the one reason
    expect(note.textContent).toContain('Pit-call verdict, model-optimal pit lap.')
    expect(document.body.textContent).not.toMatch(/AX-18|PIT_CALL|pit_strategy|2024_1/)
  })

  it('an unavailable value is a dash with its reason, never 0', () => {
    const un = card('race.teammate_gap:2020_14:HAM')
    wrap(<AnswerView answer="No value is published for HAM." sources={{ ...sourcesOf([un]), entities: entities as unknown as EntityRow[] }} />)
    const rows = screen.getAllByTestId('unusable-card')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('Lewis Hamilton')
    expect(rows[0].textContent).toContain('\u2014')
    expect(rows[0].textContent).toContain('Rated on 1 paired lap')
    expect(rows[0].textContent).not.toContain(un.id)
    expect(rows[0].textContent).not.toMatch(/\b0\b(?! of)/)
  })

  it('rule failures are one deduplicated plain-English notice with no codes', () => {
    wrap(
      <AnswerView
        answer="NOR gained 0.0413 s."
        sources={sourcesOf([corner])}
        notes={[
          { kind: 'rule', code: 'THIN_SAMPLE', detail: 'missing wording (1)' },
          { kind: 'rule', code: 'THIN_SAMPLE', detail: 'missing wording (1)' },
          { kind: 'loop', code: 'REPAIR_FAILED', detail: 'the repair turn returned no answer text' },
        ]}
      />,
    )
    const notice = screen.getByTestId('checker-notice')
    expect(notice.textContent).toContain('Our checker flagged this answer')
    expect(screen.getAllByTestId('flag-rule')).toHaveLength(1)
    expect(notice.textContent).toContain('The sample is small')
    expect(notice.textContent).not.toMatch(/THIN_SAMPLE|REPAIR|missing wording/)
  })

  it('a skipped re-check is said', () => {
    wrap(<AnswerView answer="x" sources={sourcesOf([])} repairSkipped />)
    expect(screen.getByTestId('flag-loop').textContent).toContain('ran out of steps')
  })

  it('marks: measured and experimental numbers are told apart', () => {
    const observed: Card = { ...corner, id: 'corner_phase.season:2024:NOR:obs', label: 'measured' }
    const experimental: Card = { ...corner, id: 'corner_phase.season:2024:NOR:exp', label: 'experimental', value: 7.25, display: '7.25 s' }
    wrap(<AnswerView answer="Saw 0.0413 s and 7.25 s." sources={sourcesOf([observed, experimental])} />)
    expect(chip(/^0\.0413 s, measured/).textContent).toBe('0.0413 s')
    expect(chip(/^7\.25 s, estimate/).textContent).toContain('est.')
  })

  it('Sources starts closed, lists only used published cards, with human titles and no ids', () => {
    const un = card('race.teammate_gap:2020_14:HAM') // unavailable, named by id in the text
    wrap(<AnswerView answer={`NOR gained 0.0413 s. No value [card ${un.id}].`} sources={{ ...sourcesOf([corner, gap, un]), entities: entities as unknown as EntityRow[] }} />)
    const box = screen.getByTestId('sources') as HTMLDetailsElement
    expect(box.open).toBe(false)
    expect(box.querySelector('summary')!.textContent).toBe('Sources (1)')
    const rows = screen.getAllByTestId('source-row')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('Lando Norris \u00b7 2024 season')
    expect(rows[0].textContent).toContain('Cornering compared with the team: braking')
    expect(rows[0].textContent).toContain('Based on 294 corner samples')
    expect(within(rows[0]).getByRole('link', { name: /^Open page/ }).getAttribute('href')).toContain('/drivers/corner-skill')
    expect(box.textContent).not.toMatch(/corner_phase|race\.teammate_gap/)
  })

  it('has no Sources list when no card is used', () => {
    wrap(<AnswerView answer="Nothing here." sources={sourcesOf([corner])} />)
    expect(screen.queryByTestId('sources')).toBeNull()
  })

  it('an order-statistic median interval says approximate range, not 95%; other kinds keep their level', () => {
    const base = { low: 0.1, high: 0.9, source_columns: [] as string[] }
    const median: Card = { ...gap, display: '0.62 s', interval: { ...base, level: 0.95, kind: 'ci_order_stat_median' } }
    const { unmount } = wrap(<AnswerView answer="VER was 0.62 s a lap faster." sources={sourcesOf([median])} />)
    fireEvent.click(chip(/^0\.62/))
    const d = screen.getByTestId('chip-details').textContent ?? ''
    expect(d).toContain('Approximate range')
    expect(d).not.toContain('95%')
    unmount()
    const wilson: Card = { ...gap, display: '0.62 s', interval: { ...base, level: 0.95, kind: 'wilson_95' } }
    wrap(<AnswerView answer="VER was 0.62 s a lap faster." sources={sourcesOf([wilson])} />)
    fireEvent.click(chip(/^0\.62/))
    expect(screen.getByTestId('chip-details').textContent).toContain('95%')
  })

  it('pieces keeps the text between numbers intact', () => {
    const { parts } = pieces('A 0.0413 B 9.87 C', sourcesOf([corner]))
    expect(joined(parts)).toBe('A 0.0413 B 9.87 C')
    expect(parts.filter((p) => p.kind === 'struck').map((p) => p.text)).toEqual(['9.87'])
  })

  it('a leading minus (hyphen or U+2212) is inside the chip or the strike, and the text stays intact', () => {
    for (const sign of ['-', '\u2212']) {
      const answer = `Change of ${sign}0.0413 s, not ${sign}9.87 s.`
      const { parts } = pieces(answer, sourcesOf([corner]))
      expect(parts.filter((p) => p.kind === 'chip').map((p) => p.text)).toEqual([`${sign}0.0413`])
      expect(parts.filter((p) => p.kind === 'struck').map((p) => p.text)).toEqual([`${sign}9.87`])
      expect(joined(parts)).toBe(answer)
    }
  })

  it('a range such as 3-5 does not pull the hyphen into a chip', () => {
    const { parts } = pieces('Laps 3-5 held.', sourcesOf([corner]))
    expect(parts.some((p) => p.kind !== 'text' && p.text.startsWith('-'))).toBe(false)
  })

  it('does not execute markup in the answer text', () => {
    const { container } = wrap(<AnswerView answer={'<img src=x onerror=alert(1)> 0.0413'} sources={sourcesOf([corner])} />)
    expect(container.querySelector('img')).toBeNull()
  })
})

describe('AnswerView layout', () => {
  const gap = card('race.teammate_gap:2024_1:VER')
  const src = sourcesOf([gap])

  it('hides every kind of citation, and keeps ordinary brackets and the numbers in them', () => {
    const id = gap.id
    wrap(
      <AnswerView
        answer={`VER was 0.62 s faster [card ${id}] over 46 laps (see below) \u3010card ${id}\u3011 (card ${id}). Source: ${id} [result q0000000001].`}
        sources={src}
      />,
    )
    const text = answerText().textContent ?? ''
    expect(text).not.toMatch(/card|race\.teammate_gap|q000|\[|\u3010/)
    expect(text).toContain('(see below)')
    expect(text).toContain('faster over 46 laps')
    expect(screen.getAllByTestId('number-chip')).toHaveLength(2)
  })

  it('renders paragraphs, lists, headings, bold and table rows instead of raw markdown', () => {
    wrap(<AnswerView answer={'## Stops\n\n**VER** was quicker:\n- by **0.62 s**\n- over 46 laps\n\n1. first\n2. second\n\n| Lap | Tyre |\n|---|---|\n| one | Soft |'} sources={src} />)
    const root = answerText()
    expect(root.textContent).not.toMatch(/[*#|]|---/)
    expect(root.querySelectorAll('ul li')).toHaveLength(4)
    expect(root.querySelectorAll('ol li')).toHaveLength(2)
    expect([...root.querySelectorAll('strong')].map((e) => e.textContent)).toContain('VER')
    expect(root.querySelector('strong [data-testid="number-chip"]')).toBeTruthy()
    expect(root.textContent).toContain('Lap \u00b7 Tyre')
  })
})

describe('AnswerView "Go to page" buttons (navigate results)', () => {
  const sources = { cards: [], results: [], texts: [] }
  it('renders a button to a shipped route, labelled with the page title, routed by the app router', () => {
    wrap(<AnswerView answer="Here it is." sources={sources} links={['/tyre-strategy/degradation?season=2024']} />)
    const a = screen.getByTestId('go-to-page')
    expect(a.getAttribute('href')).toBe('/tyre-strategy/degradation?season=2024')
    expect(a.textContent).toMatch(/^Go to page: \S/)
  })
  it('renders nothing for a route that is not shipped, an external URL or a protocol-relative URL', () => {
    wrap(<AnswerView answer="x" sources={sources} links={['/nope?season=2024', 'https://evil.example/', '//evil.example/a', '/race-craft/overtakes']} />)
    expect(screen.queryByTestId('go-to-page')).toBeNull()
  })
  it('renders no button when there are no links', () => {
    wrap(<AnswerView answer="x" sources={sources} />)
    expect(screen.queryByTestId('go-to-page')).toBeNull()
  })
})


describe('AnswerView: lap times and driver names', () => {
  const lap = {
    ...card('race.teammate_gap:2024_1:VER'),
    id: 'race.fastest_lap:2024_1',
    kind: 'race.fastest_lap',
    metric: 'fastest_valid_lap_time_s',
    unit: 's',
    value: 92.608,
    display: 'VER, 1:32.608 on lap 39 (fastest valid timed lap; deleted laps are not counted)',
    interval: null,
    scope: { ...card('race.teammate_gap:2024_1:VER').scope, driver_id: 'VER', constructor_id: 'Red Bull Racing', lap: 39 },
  } as unknown as Card
  const src = { cards: [lap], results: [], texts: ['Who drove the fastest lap at Bahrain 2024?'], entities: entities as unknown as EntityRow[] }

  it('a lap time with spaces round the colon is one chip', () => {
    wrap(<AnswerView answer="VER set a (1 : 32.608) on lap 39." sources={src} />)
    expect(screen.getByRole('button', { name: /^1 : 32\.608, / })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^32\.608, / })).toBeNull()
    expect(screen.queryByTestId('struck-number')).toBeNull()
  })

  it('a wrong driver name is struck through and explained in plain words', () => {
    wrap(<AnswerView answer="The fastest lap at Bahrain 2024 was set by Lewis Hamilton in 1:32.608." sources={src} />)
    const struck = screen.getByTestId('struck-name')
    expect(struck.tagName).toBe('DEL')
    expect(struck.textContent).toContain('Lewis Hamilton')
    expect(screen.getByTestId('flag-name').textContent).toBe('Crossed out: Lewis Hamilton. The data used for this answer is about Max Verstappen, not Lewis Hamilton.')
    // the number is still a chip: only the name is struck
    expect(screen.queryByTestId('struck-number')).toBeNull()
    expect(screen.getByRole('button', { name: /^1:32\.608, / })).toBeTruthy()
  })

  it('the right driver, by name or code, shows no name note', () => {
    wrap(<AnswerView answer="Max Verstappen (VER) set it for Red Bull on lap 39." sources={src} />)
    expect(screen.queryByTestId('struck-name')).toBeNull()
    expect(screen.queryByTestId('checker-notice')).toBeNull()
  })

  it('pieces() reports the names, and with no entities nothing is flagged', () => {
    expect(pieces('Lewis Hamilton won.', src).names.map((n) => n.text)).toEqual(['Lewis Hamilton'])
    expect(pieces('Lewis Hamilton won.', { ...src, entities: undefined }).names).toEqual([])
  })

  it('one wrong person named twice is flagged once', () => {
    wrap(<AnswerView answer="Lewis Hamilton set it. HAM was quick. Hamilton again." sources={src} />)
    expect(screen.getAllByTestId('struck-name')).toHaveLength(3)
    expect(screen.getAllByTestId('flag-name')).toHaveLength(1)
  })

  it('cards of a different race than the question names: one race warning first, and their numbers marked', () => {
    const japan = { ...lap, id: 'race.fastest_lap:2024_4', scope: { ...lap.scope, race_id: '2024_4' } } as Card
    for (const answer of ['VER set it, 1:32.608 [card race.fastest_lap:2024_4].', 'VER set it, 1:32.608.']) {
      const { unmount } = wrap(<AnswerView answer={answer} sources={{ ...src, cards: [japan] }} />)
      expect(screen.getAllByTestId('flag-race')).toHaveLength(1)
      expect(screen.getByTestId('flag-race').textContent).toBe(
        'You asked about the 2024 Bahrain Grand Prix, but this answer used data from the 2024 Japanese Grand Prix. Don\u2019t rely on it.',
      )
      expect(screen.getByRole('button', { name: /^1:32\.608, measured|^1:32\.608, .*different race/ }).textContent).toContain('other race')
      expect(answerText().textContent).not.toContain('fastest_lap')
      unmount()
    }
  })
})

describe('AnswerView: card kinds written in prose', () => {
  it('reads a kind name as its title', () => {
    wrap(<AnswerView answer="The cards (pit_strategy.verdict, `pit_strategy.optimal_lap`) are held." sources={sourcesOf([])} />)
    expect(screen.getByTestId('answer-text').textContent).toBe('The cards (pit-call verdict, model-optimal pit lap) are held.')
  })
})

describe('AnswerView: an answer made up without any lookup (a real gpt-oss run)', () => {
  it('says first that nothing was looked up, strikes the numbers and hides the invented citation', () => {
    wrap(<AnswerView answer="A three-stop race: laps 1 to 31 on hard tyres [card race.stint:2024_1:VER]." sources={sourcesOf([])} />)
    const items = screen.getByTestId('checker-notice').querySelectorAll('li')
    expect(items[0].textContent).toContain('did not look up any data')
    expect(screen.getAllByTestId('struck-number')).toHaveLength(2)
    expect(screen.getByTestId('answer-text').textContent).not.toContain('race.stint')
    expect(screen.queryByTestId('sources')).toBeNull()
  })
  it('says nothing of the kind about a refusal with no number', () => {
    wrap(<AnswerView answer="I cannot answer that." sources={sourcesOf([])} />)
    expect(screen.queryByTestId('checker-notice')).toBeNull()
  })
})

describe('AnswerView: a comma after a number', () => {
  it('stays in the sentence, outside the chip and the strike', () => {
    const gap = card('race.teammate_gap:2024_1:VER') // 0.62 s over 46 laps
    wrap(<AnswerView answer="On 46, not 99, laps." sources={sourcesOf([gap])} />)
    expect(screen.getByTestId('number-chip').getAttribute('aria-label')).toMatch(/^46, (measured|calculated|estimate)\. Show source$/)
    expect(screen.getByTestId('number-chip').firstElementChild!.textContent).toBe('46')
    expect(screen.getByTestId('struck-number').textContent).toBe('99')
    expect(screen.getByTestId('flag-number').textContent).toContain('Crossed out: 99.')
    expect(screen.getByTestId('answer-text').textContent!.replace(/calc\./, '')).toBe('On 46, not 99, laps.')
  })
})
