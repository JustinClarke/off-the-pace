// The drawer's words for fans: human titles for cards, plain sentences for what the checker flags, for figures that
// are not published and for values that do not exist. No card id, rule code or ticket number leaves this file.
// It only words things: what is flagged, held or unavailable is decided by the checker, the grounding checks and the cards.
import type { Card } from '../cards/card.types'
import { heldGroup, type HeldGroup } from '../cards/heldReason'
import type { Note } from '../core/loop'
import type { EntityRow } from '../listValues'
import type { UngroundedName } from '../nameGrounding'

export type Mark = 'measured' | 'calculated' | 'estimate' | 'unavailable'

/** The fan-facing word for a card label. */
export function labelWord(card: Pick<Card, 'label'>): Mark {
  switch (card.label) {
    case 'measured':
      return 'measured'
    case 'computed':
      return 'calculated'
    case 'unavailable':
      return 'unavailable'
    default:
      return 'estimate'
  }
}

export const MARK_TIPS: Record<Mark, string> = {
  measured: 'Read straight from the timing data.',
  calculated: 'Worked out from the timing data, for example a median lap gap. Traffic and adjustments can still affect it.',
  estimate: 'From a model, not a direct measurement.',
  unavailable: 'No value exists for this, so you see a dash and the reason. Never a zero.',
}

export const ESTIMATE_NOTE = 'Estimate: from a model, not a direct measurement. The page shows how it is built.'
export const RESULT_NOTE = 'A plain count or average worked out from the published data. It is not a rating or a model prediction.'

const rows = (entities: readonly EntityRow[] | undefined, domain: string) => (entities ?? []).filter((e) => e.domain === domain)
const bare = (display: string) => display.replace(/\s*\([A-Z0-9]{2,4}\)\s*$/, '')

export function driverName(code: string, entities?: readonly EntityRow[]): string {
  const e = rows(entities, 'driver').find((x) => x.code === code)
  return e ? bare(e.display) : code
}

const tidyTeam = (id: string) => (/[a-z]_|^[a-z]/.test(id) ? id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : id)

function teamName(code: string, entities?: readonly EntityRow[]): string {
  const e = rows(entities, 'constructor').find((x) => x.code === code)
  return e ? bare(e.display) : tidyTeam(code)
}

/** "2024 Bahrain Grand Prix"; a race the table does not know is named by season and round. */
export function raceName(raceId: string, entities?: readonly EntityRow[]): string {
  const e = rows(entities, 'race').find((x) => x.code === raceId)
  if (e) return e.display.replace(/\s*\(round \d+\)\s*$/i, '')
  const [season, round] = raceId.split('_')
  return round ? `${season} season, round ${round}` : raceId
}

const KIND_TITLES: Record<string, string> = {
  'race.result': 'Race result',
  'race.winner': 'Race winner',
  'race.fastest_lap': 'Fastest lap',
  'race.teammate_gap': 'Gap to teammate',
  'race.coverage': 'How complete the race data is',
  'race.cautions': 'Safety car and caution laps',
  'driver_race.pit_stops': 'Pit stops and tyres',
  'season.teammate_gap': 'Season gap to teammate',
  'season.results': 'Season results',
  'era_rating.season': 'Era rating',
  'corner_phase.season': 'Cornering compared with the team',
  'race_control.pooled_rate': 'How often cautions happen',
  'pit_strategy.verdict': 'Pit-call verdict',
  'pit_strategy.optimal_lap': 'Model-optimal pit lap',
  'pit_strategy.opportunity_cost': 'Time lost to pit timing',
  'race_driver.skill_components': 'Time-loss breakdown',
  'lap_waterfall.component': 'Lap-time breakdown',
  'sector_decomposition.component': 'Sector breakdown',
  'race_lost.component': 'Where the race was lost',
  'data_quality.race': 'Usable-lap counts',
  'dirty_air.price': 'Time lost in dirty air',
  'driver_isolation.race': 'Pace with traffic removed',
  'driver_isolation.stint': 'Stint pace with traffic removed',
  'driver_consistency.season': 'Consistency',
  'wet_race.specialist': 'Wet-race rating',
  'ghost_race.standings': 'Equal-car race standings',
  'counterfactual_championship.season': 'Equal-car championship',
  'hidden_performance.season': 'Hidden performance',
  'constructor_structural_pace.season': 'Underlying car pace',
  'constructor_team_averages.season': 'Team average car pace',
  'constructor_circuit_interaction.season': 'Car and circuit fit',
  'party_mode.season': 'Party-mode pace',
  'season_driver.skill_benchmark': 'Driver skill benchmark',
  'tyre_cliff_survival.profile': 'Tyre life',
  'ml.cliff_probability': 'Predicted tyre drop-off',
  'ml.prediction_band': 'Predicted lap-time range',
}

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const KIND_NAME = new RegExp(`\\b(?:${Object.keys(KIND_TITLES).map((k) => k.replace('.', '\\.')).join('|')})\\b(?!:)`, 'g')

/** A card kind written in prose ("pit_strategy.verdict") read as its title. Display only. */
export function plainKinds(text: string): string {
  return text.replace(KIND_NAME, (k) => KIND_TITLES[k].toLowerCase())
}

export function kindTitle(kind: string): string {
  return KIND_TITLES[kind] ?? sentenceCase(kind.replace(/[._]+/g, ' '))
}

export interface CardTitle {
  /** Who and when: "Max Verstappen · 2024 Bahrain Grand Prix". */
  subject: string
  /** What the number is: "Pit stops and tyres". */
  what: string
}

export function cardTitle(card: Card, entities?: readonly EntityRow[]): CardTitle {
  const s = card.scope
  const who = s.driver_id ? driverName(s.driver_id, entities) : s.constructor_id ? teamName(s.constructor_id, entities) : null
  const when = s.race_id ? raceName(s.race_id, entities) : s.season ? `${s.season} season` : 'All seasons'
  let what = kindTitle(card.kind)
  const tail = card.id.split(':').pop() ?? ''
  if (card.kind === 'corner_phase.season' || card.kind === 'race_control.pooled_rate') what = `${what}: ${tail.replace(/_/g, ' ')}`
  return { subject: [who, when].filter(Boolean).join(' · '), what }
}

const COMPOUNDS = /\b(HYPERSOFT|ULTRASOFT|SUPERSOFT|SUPERHARD|SOFT|MEDIUM|HARD|INTERMEDIATE|WET|UNKNOWN)\b/g

/** The card's published display text with driver codes spelled out and data codes turned into words. */
export function cardValue(card: Card, entities?: readonly EntityRow[]): string {
  if (card.value === null) return '—'
  const raw = card.display ?? `${typeof card.value === 'number' ? Math.round(card.value * 1000) / 1000 : String(card.value)}${card.unit ? ` ${card.unit}` : ''}`
  const codes = new Map(rows(entities, 'driver').map((e) => [e.code, bare(e.display)]))
  return raw
    .replace(/^OK:\s*/, '')
    .replace(/\b[A-Z]{3}\b/g, (c) => codes.get(c) ?? c)
    .replace(COMPOUNDS, (c) => c.charAt(0) + c.slice(1).toLowerCase())
    .replace(/\ba any caution\b/g, 'a caution of any kind')
}

const UNITS: Record<string, string> = { cells: 'corner samples', rows: 'rows of data' }

/** "Based on 46 laps", or nothing for a count that adds nothing (a single race result). */
export function sampleWords(card: Card): string {
  const { count, unit } = card.n
  if (!count || (count === 1 && unit === 'races')) return ''
  const word = UNITS[unit] ?? unit
  return `Based on ${count} ${count === 1 ? word.replace(/s$/, '') : word}`
}

/** An unavailable card's reason without data codes. */
export function unavailableWords(reason: string | null | undefined): string {
  const r = (reason ?? '')
    .replace(/race coverage [A-Z][A-Z0-9_]+\s*/g, '')
    .replace(/:?\s*suppressed, no value/gi, ', too few to give a figure')
    .replace(/\b[A-Z]{2}-\d+\b/g, '')
    .replace(/\b[A-Z]+(?:_[A-Z0-9]+)+\b:?\s*/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return r ? sentenceCase(r) : 'No value is published for this'
}

const HELD_WHY: Record<HeldGroup, string> = {
  pit: 'The pit-call method is not reliable enough to give a verdict.',
  wake: 'It relies on an estimate of time lost in dirty air that is not reliable enough to publish.',
  ml: 'Model predictions are not published.',
  other: 'It is not published.',
}

export interface HeldLine {
  /** "Pit-call verdict, model-optimal pit lap". */
  what: string
  why: string
}

/** One line per reason a figure is not published, however many cards or kinds share it. */
export function heldLines(kinds: readonly string[]): HeldLine[] {
  const by = new Map<HeldGroup, string[]>()
  for (const k of kinds) {
    const g = heldGroup(k)
    const names = by.get(g) ?? []
    const name = kindTitle(k)
    if (!names.includes(name)) names.push(name)
    by.set(g, names)
  }
  return [...by].map(([g, names]) => ({ what: names.map((n, i) => (i ? n.charAt(0).toLowerCase() + n.slice(1) : n)).join(', '), why: HELD_WHY[g] }))
}

/** For each rule: what to tell a fan when the wording is missing, and when the answer says something it should not. */
export const RULE_WORDS: Record<string, string> = {
  IN_SAMPLE_FIT: 'These results come from data the model learned from, so they do not prove it can predict.',
  CV_FOLD_NOT_CLEAN_HOLDOUT: 'The 2025 test season is not a fully independent test of the model.',
  NO_2026_DATA: 'This site has no 2026 data.',
  THIN_SAMPLE: 'The sample is small, so treat the figure as a rough direction only.',
  CALIBRATION_FLAGGED_CIRCUIT: 'The model is less reliable at this circuit, and the figure is not all down to the driver.',
  OUTSIDE_ENVELOPE: 'This is outside what the model was trained on, so its prediction is unreliable.',
  PREDICTION_CARRIES_BAND: 'A prediction has a range of likely values; it is not one certain number.',
  WIN_CARRIES_INTERVAL: 'The size of this advantage is uncertain.',
  CLAIM_INSIDE_NOISE: 'The difference is small enough to be chance.',
  VALIDATION_GRADE_BELOW_PASS: 'This rating did not pass our quality checks, so do not rank drivers by it.',
  PURE_PACE_WITHIN_ERA: 'Figures from different rule eras cannot be compared.',
  MISSING_RATING_IS_NOT_ZERO: 'A missing rating is not a zero and does not mean there was no difference.',
  NO_CAMPAIGN_REJECTION: 'No result across the whole set of tests can be quoted yet.',
  PIT_CALL_REPRODUCTION_RATE: 'Pit calls cannot be judged here: our method matches the call teams really made only about a third of the time.',
  CHANCE_LINE_EXPERIMENTAL: 'The chance figure is experimental and failed its accuracy test.',
  CHANCE_LINE_QUOTABLE: 'The experimental chance figure should not be quoted.',
  DIRTY_AIR_MODELLED_NOT_MEASURED: 'Time lost in dirty air is a model estimate, not a measurement.',
  COMPUTED_NOT_CARD_WORDING: 'This is a plain count or average, not a rating or a model result.',
  HELD_CARD_WORDING: 'Part of what was asked is not published yet, so no figure or guess for it should be relied on.',
  UNAVAILABLE_IS_NOT_ZERO: 'There is no value here. That is not the same as zero.',
  LAP_MAP_GREY_CELL: 'A grey square on the lap map can mean clear air or missing data.',
  SURVIVAL_LOWER_BOUND: 'This is the least the tyre has been seen to last, not its limit.',
  GHOST_IS_COUNTERFACTUAL: 'This is a statistical reconstruction, not proof of what would have happened.',
  ONE_SKILL_MEASURE: 'Different skill measures are on different scales and should not be ranked against each other.',
  AIR_STATE_FILTER: 'This figure is not adjusted for dirty air or traffic.',
  TRAFFIC_IN_GAP: 'Traffic can affect this comparison, so it is not a pure measure of driver skill.',
  GAP_EVIDENCE_CLOSE: 'The two drivers were too close to call.',
  GAP_EVIDENCE_UNCERTAIN: 'The data cannot say which driver was faster.',
  TRAFFIC_IMBALANCE_SENSITIVE: 'The comparison changes with how much traffic each driver had.',
  TRAFFIC_UNMEASURED: 'Traffic could not be measured on most of these laps.',
  GAP_INTERVAL_APPROXIMATE: 'The range shown is approximate.',
  GAP_NOT_TYRE_ADJUSTED: 'This gap is not adjusted for tyres.',
  RATING_TRUST_LABEL: 'This gap rests on too few laps to be certain.',
  RANK_WITHIN_CI: 'The exact ranking is not clear: neighbouring drivers are too close to separate.',
  POOLED_SC_RATE_ONLY: 'The safety car rate covers all circuits together; there is no reliable figure for one track.',
  NOT_INDEPENDENT_EVIDENCE: 'These figures use the same data, so they do not confirm each other.',
  COUNT_NOT_CAUSE: 'A count cannot show why something happened.',
  ONE_SKILL_MEASURE_NAMED: 'This is one particular measure, not a verdict on a driver’s overall skill.',
}

export const UNKNOWN_RULE = 'One of our accuracy checks was not met.'
export const OUT_OF_STEPS = 'The assistant ran out of steps before it could finish checking this answer.'
export const NOTHING_FETCHED = 'The assistant did not look up any data for this answer. Don\u2019t rely on any of it, including the parts that are not crossed out.'

const list = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

export interface FlagInput {
  /** Numbers struck through because nothing backs them. */
  numbers: readonly string[]
  names: readonly UngroundedName[]
  notes: readonly Note[]
  repairSkipped?: boolean
  /** No card and no query result was fetched for this question at all. */
  nothingFetched?: boolean
  /** The race the question named, when a race flag needs its season. */
  entities?: readonly EntityRow[]
}

export interface Flag {
  key: 'lookup' | 'race' | 'number' | 'name' | 'rule' | 'loop'
  text: string
}

/** Everything the checker flagged, in plain English, each thing said once. The race warning comes first. */
export function flagsOf({ numbers, names, notes, repairSkipped, nothingFetched, entities }: FlagInput): Flag[] {
  const out: Flag[] = []
  const add = (key: Flag['key'], text: string) => {
    if (!out.some((f) => f.text === text)) out.push({ key, text })
  }
  // Only crossed-out figures say the words around them are made up too; a plain refusal needs no warning.
  if (nothingFetched && numbers.length) add('lookup', NOTHING_FETCHED)
  const races = names.filter((n) => n.kind === 'race')
  for (const r of races) {
    // The note reads "Asked about <race> <season>, but the cards are for <race_id> <name>".
    const season = /(\d{4}), but the cards/.exec(r.note)?.[1] ?? ''
    add('race', `You asked about the ${season} ${r.entity}, but this answer used data from the ${raceName(r.cardSays[0] ?? '', entities)}. Don’t rely on it.`)
  }
  const unique = [...new Set(numbers)]
  if (unique.length) {
    add('number', `Crossed out: ${list(unique)}. ${unique.length > 1 ? 'These numbers don’t' : 'This number doesn’t'} match any of our data.`)
  }
  const byEntity = new Map<string, UngroundedName>()
  for (const n of names) if (n.kind === 'name' && !byEntity.has(n.entity)) byEntity.set(n.entity, n)
  if (byEntity.size) {
    const wrong = [...byEntity.keys()]
    const covered = [...new Set([...byEntity.values()].flatMap((n) => n.cardSays))].map((c) => {
      const d = driverName(c, entities)
      return d !== c ? d : teamName(c, entities)
    })
    add('name', `Crossed out: ${list(wrong)}. The data used for this answer is about ${list(covered)}, not ${list(wrong)}.`)
  }
  for (const n of notes) {
    if (n.kind === 'rule') add('rule', RULE_WORDS[n.code] ?? UNKNOWN_RULE)
    else if (n.kind === 'loop' && n.code === 'ROUND_LIMIT') add('loop', OUT_OF_STEPS)
  }
  if (repairSkipped) add('loop', OUT_OF_STEPS)
  return out
}
