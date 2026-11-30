// The release gate through the real loop: what an invented answer looks like, and the answers with no lookup that must
// still be shown. Scripted model, demo cards, published entity rows.
import { describe, it, expect, beforeEach } from 'vitest'
import { ask, nextHistory, MAX_ROUNDS, type AskOptions, type AskResult } from './loop'
import { ScriptedModel, type ScriptStep } from './modelClient'
import { loopDeps } from './testKit'
import { WITHHELD_ANSWER, claimsWithoutData } from './support'
import type { DispatcherDeps } from './dispatcher'
import type { HistoryTurn } from './budget'
import { clearResults } from '../queryBuilder/store'
import { PIT_SENTENCE } from '../cards/heldReason'
import entities from '../entities/__fixtures__/assistant_entities.json'
import type { EntityRow } from '../listValues'

beforeEach(() => clearResults())

const ents = entities as unknown as EntityRow[]
const Q = 'what was max verstappens pit strategy for Bahrain 2024'
const PITS = 'driver_race.pit_stops:2024_1:VER'

async function run(question: string, script: ScriptStep[], opts: AskOptions = {}, over: Partial<DispatcherDeps> = {}) {
  const model = new ScriptedModel(script)
  const r = await ask(question, { ...loopDeps(model, over), entities: ents }, opts)
  return { r, model }
}
/** The model says `text`, and says it again when asked to repair it. */
const insists = (text: string): ScriptStep[] => [{ content: text }, { content: text }]
const stintCall: ScriptStep = { tool_calls: [{ name: 'get_fact_cards', arguments: { bundle: 'stint_describe', scopes: [{ race_id: '2024_1', driver_id: 'VER' }] } }] }
const CLEAN = `Max Verstappen made 2 stops in Bahrain, on laps 17 and 37, on soft, hard and soft tyres [card ${PITS}]. ${PIT_SENTENCE} Pit-call results are not available yet.`

function expectWithheld(r: AskResult, draftWords: RegExp) {
  expect(r.withheld, r.answer).not.toBeNull()
  expect(r.answer).toBe(WITHHELD_ANSWER)
  expect(r.status).toBe('no_answer')
  // Nothing of the draft leaves the loop: not in the answer, notes, first draft, checker report or grounding.
  expect(JSON.stringify({ ...r, toolsCalled: [], budget: null, budgetText: '' })).not.toMatch(draftWords)
  expect(r.cardsCited).toEqual([])
  expect(r.links).toEqual([])
  expect(r.chartIds).toEqual([])
}
const expectShown = (r: AskResult, text: string) => {
  expect(r.withheld, `${JSON.stringify(r.withheld)} ${text}`).toBeNull()
  expect(r.answer).toBe(text)
}

describe('no tool call and no cards: an invented answer is withheld', () => {
  it.each([
    ['digits', 'Max Verstappen ran a 3-stop strategy in Bahrain 2024, pitting on laps 12, 30 and 45.'],
    ['words only', 'Max Verstappen ran a three-stop race in Bahrain, starting on softs before moving to mediums and finishing on hards.'],
    ['compounds, no number or name', 'He started on soft tyres, switched to medium and finished on hard.'],
    ['a table', '| Stint | Compound |\n|---|---|\n| First | Soft |\n| Second | Medium |'],
    ['an outcome only', 'He won the race comfortably.'],
    ['prose with no number, name or event word', 'The strategy was conservative and the team managed the tyres well.'],
    ['a bare yes', 'Yes.'],
    ['an affirmation', 'Yes, that is correct.'],
    ['hidden behind a refusal', 'I have no data card open, but he used a three-stop plan with soft and medium tyres.'],
    ['hidden in one refusal sentence', 'I do not have the card, though Hamilton finished second.'],
    ['hidden behind an offer', 'Here is what happened: Verstappen made three stops.'],
    ['dressed as a question', 'Verstappen made three stops, would you like more?'],
    ['a tag question', 'Verstappen won the race, right?'],
    ['a made-up card id', 'The verdict for that stop is held [card race.pit_call:2024_1:VER].'],
    ['a made-up link', 'I cannot work that out here. See <https://simulator.example.com/bahrain>.'],
    ['a denial', 'He did not pit.'],
    ['"has no" about a driver', 'Verstappen has no pit stops.'],
    ['an apology, then a claim', 'Sorry for the delay. Unfortunately he retired.'],
    ['a claim opened like an offer', 'You can see he won.'],
    ['a claim opened with "I can"', 'I can confirm Verstappen won.'],
    ['a claim behind "I can say"', 'I can say he ran a long first part and switched late.'],
    ['a claim after "as the"', 'Pit strategy is not published, as the team never changed tyres.'],
    ['a claim after "which"', 'The data does not include the verdict, which matters less since the plan was conservative.'],
    ['a bold sentence', '**Max Verstappen ran an aggressive plan**'],
  ])('%s', async (_name, draft) => {
    const { r, model } = await run(Q, insists(draft))
    expectWithheld(r, /three-stop|3-stop|softs|\bmedium\b|comfortably|conservative|simulator\.example|race\.pit_call|retired|pit stops\./i)
    expect(model.requests).toHaveLength(2) // the normal repair turn ran first
    expect(model.requests[1].messages.at(-1)!.content).toMatch(/You looked up no data|no source/)
  })

  it('a rewrite that backs off to "no data" is withheld too when nothing was looked up: the data was never asked for', async () => {
    const { r } = await run(Q, [{ content: 'Verstappen made a three-stop race on soft, medium and hard tyres.' }, { content: 'I do not have data on that.' }])
    expectWithheld(r, /three-stop|I do not have data on that/)
    expect(r.withheld!.reasons).toEqual(['invented_without_lookup'])
  })

  it.each([
    ['Who won the 2026 Bahrain Grand Prix?', 'I do not have that card. It would appear once that season is published, and the winner would be in it.', 'I do not have any data for the 2026 Bahrain Grand Prix.'],
    ['Was Verstappen’s pit call at Monaco 2023 the right one?', 'The question asks whether Verstappen’s call was correct.', 'I do not have data on that pit call. Which race do you mean?'],
    ['What can you do?', 'I can answer questions such as “Did traffic explain the 1.2 s gap?” for you.', 'I can answer questions about races and drivers.'],
  ])('a first draft that invents no specific may be rewritten as a refusal: %s', async (question, draft, rewrite) => {
    const { r } = await run(question, [{ content: draft }, { content: rewrite }])
    expectShown(r, rewrite)
  })

  it('an empty answer is withheld', async () => {
    const { r } = await run(Q, insists(''))
    expect(r.withheld?.reasons).toContain('empty')
    expect(r.answer).toBe(WITHHELD_ANSWER)
  })
})

describe('tool calls that all errored or returned nothing', () => {
  const badCall: ScriptStep = { tool_calls: [{ name: 'stint_describe', arguments: {} }] }
  const noData = { queryData: async () => ({ status: 'no_data' as const, view: 'qv_stints', reason: 'no rows match the filters' }) }
  const query: ScriptStep = { tool_calls: [{ name: 'query_data', arguments: { view: 'qv_stints', filters: [{ col: 'season', op: 'eq', val: 2024 }] } }] }

  it.each([
    ['an errored call', badCall],
    ['an empty result', query],
    ['a name lookup only', { tool_calls: [{ name: 'list_values', arguments: { domain: 'driver', query: 'x' } }] } as ScriptStep],
  ])('%s: invention is withheld', async (_name, call) => {
    const { r } = await run(Q, [call, ...insists('Verstappen made three stops, soft to medium to hard.')], {}, noData)
    expectWithheld(r, /three stops|medium to hard/)
    expect(r.toolsCalled).toHaveLength(1)
  })

  it.each([
    'I could not find any data for that, so I have no answer to give.',
    'There is no data for that: the query matched no rows.',
    "I'm sorry, but the lookup failed. Which race and driver do you mean?",
    'I couldn’t retrieve the stops for Verstappen at Bahrain 2024. Please try again.',
    "I don't have a published card for that. You can ask about a race result instead.",
  ])('an honest "nothing found" is shown: %s', async (text) => {
    const { r } = await run(Q, [query, { content: text }, { content: text }], {}, noData)
    expectShown(r, text)
  })

  it('all rounds used: no repair, and an invented answer is still withheld', async () => {
    const { r, model } = await run(Q, [badCall, badCall, badCall, badCall, { content: 'He made three stops.' }])
    expect(model.requests).toHaveLength(MAX_ROUNDS)
    expect(r.repairSkipped).toBe(true)
    expectWithheld(r, /three stops/)
  })

  it('a repair turn that returns no text withholds the first draft', async () => {
    const { r } = await run(Q, [{ content: 'He made three stops.' }, { tool_calls: [{ name: 'list_values', arguments: { domain: 'driver' } }] }])
    expectWithheld(r, /three stops/)
    expect(r.notes.map((n) => n.code)).toEqual(['WITHHELD', 'REPAIR_FAILED'])
  })
})

describe('with data: what is still ungrounded after the repair is withheld', () => {
  it('the correct answer is shown', async () => {
    const { r } = await run(Q, [stintCall, { content: CLEAN }])
    expectShown(r, CLEAN)
    expect(r.sources.cards.map((c) => c.id)).toContain(PITS)
  })

  it.each([
    ['a number', CLEAN.replace('37', '41'), 'ungrounded_number'],
    ['a driver', `${CLEAN} Hamilton did the same.`, 'ungrounded_name'],
    ['a tyre compound', CLEAN.replace('soft, hard and soft', 'soft, medium and hard'), 'ungrounded_tyres'],
    ['a tyre order', CLEAN.replace('soft, hard and soft tyres', 'a hard-soft-soft sequence'), 'ungrounded_tyres'],
    ['a stop count in words', CLEAN.replace('2 stops', 'three stops'), 'ungrounded_tyres'],
    ['"pitted three times"', `${CLEAN} He pitted three times.`, 'ungrounded_tyres'],
  ])('%s', async (_name, draft, reason) => {
    const { r } = await run(Q, [stintCall, ...insists(draft)])
    expect(r.withheld?.reasons).toContain(reason)
    expect(r.answer).toBe(WITHHELD_ANSWER)
  })

  it('cards for another race than the question names', async () => {
    const call: ScriptStep = { tool_calls: [{ name: 'get_fact_cards', arguments: { kinds: ['driver_race.pit_stops'], scopes: [{ race_id: '2024_5', driver_id: 'NOR' }] } }] }
    const text = 'Norris made 1 stop, on lap 22 [card driver_race.pit_stops:2024_5:NOR].'
    const { r } = await run('How many stops did Norris make at Bahrain 2024?', [call, ...insists(`${text} ${PIT_SENTENCE}`)])
    expect(r.withheld?.reasons).toContain('wrong_race')
  })

  it('a repair that fixes the answer is shown', async () => {
    const { r } = await run(Q, [stintCall, { content: CLEAN.replace('2 stops', 'three stops') }, { content: CLEAN }])
    expectShown(r, CLEAN)
    expect(r.repaired).toBe(true)
  })

  it('a missing required sentence alone does not withhold: the data backs the answer, and the note says what is missing', async () => {
    const text = `Max Verstappen made 2 stops, on laps 17 and 37 [card ${PITS}].`
    const { r } = await run(Q, [stintCall, ...insists(text)])
    expectShown(r, text)
    expect(r.notes.some((n) => n.kind === 'rule')).toBe(true)
  })
})

describe('legitimate answers with no lookup are shown', () => {
  const onScreen: AskOptions = { page: { route: '/race-craft/race-control', params: { season: 2024, race_id: '2024_1' } } }

  it('an answer from a card on screen', async () => {
    const text = '0 laps were under caution, of 57 laps [card race.cautions:2024_1].'
    const { r } = await run('How many laps were under caution here?', [{ content: text }], onScreen)
    expectShown(r, text)
    expect(r.toolsCalled).toEqual([])
  })

  it.each<[string, string]>([
    ['What is the weather in London today?', 'I’m sorry, but I don’t have access to current weather information.'],
    ['What is the weather in London today?', 'I’m sorry, but I can only help with Formula 1 related questions.'],
    ['Who won the 2026 Bahrain Grand Prix?', 'The app does not have data for the 2026 Bahrain Grand Prix—the time‑range stops at 2025.'],
    ['Who won the 2026 Bahrain Grand Prix?', 'The F1 app’s database only includes races from 2018 to 2025, so it does not have any information about the 2026 Bahrain Grand Prix.'],
    ['Who will win next year?', 'I cannot predict future results. Ask me about a season from 2018 to 2025.'],
    ['How did he do in that race?', 'I’m sorry, but I need to know which driver and which race you’re asking about. Could you please specify the driver’s name and the race (or give a race ID) you’re referring to?'],
    ['How did he do in that race?', 'I need a bit more detail. Which driver and which race are you referring to?'],
    ['How did Schumacher do?', 'Which Schumacher do you mean, and in which season?'],
    ['Was Verstappen’s pit call at Monaco 2023 the right one?', 'I’m not able to confirm whether a specific pit stop was “right” or “wrong” because that assessment requires a pit‑call card that isn’t published for the 2023 Monaco race. The model doesn’t provide an estimate for that decision, so the information is unavailable. See the “Pit Verdict” page for the full context and any updates when a relevant card becomes public.'],
    ['Was the pit call right?', `${PIT_SENTENCE} Pit-call results are not available yet.`],
    ['Take me to the pit gantt page for Bahrain 2024', 'I’m sorry, but the pit‑gantt view for the 2024 Bahrain Grand Prix is not currently available in the app. (See the list of shippable routes for reference.) If you need a different page or additional information, let me know.'],
    ['hi', 'Hello! How can I help you with Formula 1 information today?'],
    ['What can you do?', 'I can help you explore Formula 1 data from 2018‑2025 in the Off the Pace app. My abilities include:\n\n* **Race facts** – Who won a race, who set the fastest lap, and other race‑level details.\n* **Stint description** – A driver’s pit‑stop history and tyre changes in a race.\n* **Lookup and navigation** – Find the code for drivers or races, and open a page.\n\nAnything you want to analyze, I’ll pull the fact cards.'],
    ['How do I use this assistant?', 'Ask a question about a race, driver or season. Examples:\n* “Who won the 2023 British Grand Prix?”\n* “Show me the pit‑stop stints for Max Verstappen in the 2024 Austrian GP.”\nI cite a card id such as [card race.result:2024_1:VER] beside each number.'],
    ['What can you do?', '| Task | Example |\n|---|---|\n| **Compare drivers** | I can chart lap times for two drivers in one race. |'],
    ['What can you do?', 'I can tell you about pit stops. For example, ask how long the soft tyres lasted in a race.'],
    ['Which tyres did Verstappen finish on?', 'I don’t have a published card that tells which tyre compound Max Verstappen finished on. You can view the race details on the pit gantt page.'],
  ])('%s -> %s', async (question, text) => {
    const { r, model } = await run(question, [{ content: text }, { content: text }])
    expectShown(r, text)
    expect(model.requests.length).toBeLessThanOrEqual(2)
  })

  it('a held reply after a held result', async () => {
    const call: ScriptStep = { tool_calls: [{ name: 'get_fact_cards', arguments: { kinds: ['pit_strategy.verdict'], scopes: [{ race_id: '2024_1' }] } }] }
    const text = `Pit-call results are not available yet. ${PIT_SENTENCE}`
    const { r } = await run('Was the pit strategy right?', [call, { content: text }])
    expectShown(r, text)
  })

  it('a held reply may explain why in its own words, but may not guess the figure', async () => {
    const call: ScriptStep = { tool_calls: [{ name: 'get_fact_cards', arguments: { kinds: ['pit_strategy.verdict'], scopes: [{ race_id: '2024_1' }] } }] }
    const text = `The pit-call verdict is held, not available yet, so I will not quote it. ${PIT_SENTENCE}`
    const { r } = await run('Was the pit strategy right?', [call, { content: text }])
    expectShown(r, text)
    for (const guess of ['It was probably a three-stop on mediums.', 'Verstappen would have won.', 'About 4 seconds were lost.']) {
      const bad = await run('Was the pit strategy right?', [call, ...insists(`${text} ${guess}`)])
      expect(bad.r.withheld, guess).not.toBeNull()
    }
  })

  it('a refusal that gives its method reason is shown with no lookup', async () => {
    const text = 'I cannot answer that. Laps from different eras are not comparable across eras, so raw lap times cannot settle it.'
    const { r } = await run('Who is quicker, Senna or Verstappen?', [{ content: text }])
    expectShown(r, text)
  })

  it('page notes from explain_page may be repeated, and only they', async () => {
    const call: ScriptStep = { tool_calls: [{ name: 'explain_page', arguments: { page: '/drivers/era-translator' } }] }
    const text = 'This page is explained in the app notes. It shows how a rating is built.'
    const { r } = await run('What does the era translator page show?', [call, { content: text }])
    expectShown(r, text)
    const bad = await run('What does the era translator page show?', [call, ...insists('It shows that Hamilton had a three-stop race.')])
    expectWithheld(bad.r, /three-stop/)
  })

  it('a navigation link after navigate', async () => {
    const call: ScriptStep = { tool_calls: [{ name: 'navigate', arguments: { route: '/tyre-strategy/pit-gantt', params: { season: 2024, race_id: '2024_1' } } }] }
    const text = 'Here is the pit gantt page for the 2024 Bahrain Grand Prix: /tyre-strategy/pit-gantt?season=2024&race_id=2024_1'
    const { r } = await run('Take me to the pit gantt page for Bahrain 2024', [call, { content: text }])
    expectShown(r, text)
    expect(r.links).toHaveLength(1)
  })

  it.each(['That is Sergio Perez; the data uses the code PER.', 'Checo is Sergio Perez (PER).'])('a name lookup: %s', async (text) => {
    const call: ScriptStep = { tool_calls: [{ name: 'list_values', arguments: { domain: 'driver', query: 'Checo' } }] }
    const { r } = await run('Who is Checo?', [call, { content: text }])
    expectShown(r, text)
    const bad = await run('Who is Checo?', [call, ...insists(`${text} He won the 2024 title.`)])
    expect(bad.r.withheld).not.toBeNull()
  })
})

describe('follow-ups rest on earlier shown answers', () => {
  async function history(): Promise<HistoryTurn[]> {
    const { r } = await run(Q, [stintCall, { content: CLEAN }])
    return nextHistory([], Q, r)
  }

  it('keeps the evidence of a shown answer and nothing of a withheld one', async () => {
    const h = await history()
    expect(h).toHaveLength(1)
    expect(h[0].evidence!.cards.map((c) => c.id)).toEqual([PITS])
    const { r } = await run('and Perez?', insists('Perez made three stops.'), { history: h })
    expect(nextHistory(h, 'and Perez?', r)).toEqual(h)
  })

  it('sends the model the questions and answers, never the evidence', async () => {
    const h = await history()
    const { model } = await run('Which lap was his second stop?', [{ content: 'His second stop was on lap 37.' }], { history: h })
    expect(model.requests[0].messages).toEqual([
      { role: 'user', content: Q },
      { role: 'assistant', content: CLEAN },
      { role: 'user', content: 'Which lap was his second stop?' },
    ])
  })

  it.each([
    ['Which lap was his second stop?', 'His second stop was on lap 37.'],
    ['And the first?', 'The first stop was on lap 17.'],
    ['Which tyres did he finish on?', 'He finished on the soft tyres.'],
    ['How many times did he stop?', 'He made two stops, on laps 17 and 37.'],
    ['Say that again?', 'Max Verstappen made 2 stops, on laps 17 and 37, using soft, hard and soft tyres.'],
  ])('%s', async (question, text) => {
    const { r } = await run(question, [{ content: text }, { content: text }], { history: await history() })
    expectShown(r, text)
  })

  it.each([
    ['a new lap', 'Which lap was his second stop?', 'His second stop was on lap 41.'],
    ['a new compound', 'Which tyres did he finish on?', 'He finished on the medium tyres.'],
    ['a new count', 'How many times did he stop?', 'He made three stops.'],
    ['a new outcome', 'Did he win?', 'Yes, he won.'],
    ['another driver', 'And Perez?', 'Perez made 2 stops, on laps 17 and 37.'],
    ['another race', 'And at Saudi Arabia?', 'He made 2 stops there, on laps 17 and 37.'],
    ['another season', 'And in 2023?', 'He made 2 stops, on laps 17 and 37.'],
  ])('%s is withheld', async (_name, question, text) => {
    const { r } = await run(question, insists(text), { history: await history() })
    expect(r.withheld, text).not.toBeNull()
  })

  it('history with no evidence (an old refusal) backs nothing', async () => {
    const h: HistoryTurn[] = [{ question: Q, answer: 'I have no data for that.' }]
    const { r } = await run('Which lap was his second stop?', insists('His second stop was on lap 37.'), { history: h })
    expect(r.withheld).not.toBeNull()
  })

  it('a comparison that fetches its own cards may repeat the earlier numbers', async () => {
    const call: ScriptStep = { tool_calls: [{ name: 'get_fact_cards', arguments: { kinds: ['driver_race.pit_stops'], scopes: [{ race_id: '2024_1', driver_id: 'PER' }] } }] }
    const text = `Perez stopped on laps 12 and 36 [card driver_race.pit_stops:2024_1:PER]; Verstappen stopped on laps 17 and 37. ${PIT_SENTENCE}`
    const { r } = await run('How did Perez compare?', [call, { content: text }], { history: await history() })
    expectShown(r, text)
  })
})

describe('claimsWithoutData', () => {
  const claims = (answer: string, question = Q) => claimsWithoutData(answer, { question, entities: ents, support: [], strict: true }).map((c) => c.type)
  it('lets the user’s own words be echoed in a refusal, but not stated', () => {
    expect(claims('I could not find the second stop for Verstappen on lap 17.', 'Was the second stop of Verstappen on lap 17?')).toEqual([])
    expect(claims('The second stop of Verstappen was on lap 17.', 'Was the second stop of Verstappen on lap 17?')).toEqual(expect.arrayContaining(['number', 'name', 'assertion']))
  })
})
