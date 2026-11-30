// Name grounding: the counterpart of the number check in grounding.ts. A real run answered "Lewis Hamilton" from a
// card that said by "VER", and the number check passed because 92.608 matched. This finds driver and team names (and
// driver codes) in an answer, using the published entity table (assistant_entities: code, display, aliases), and flags
// a name that no card in the session supports.
//
// What supports an entity (the "supported" set): any card scope driver_id / constructor_id (race.winner, race.fastest_lap,
// race.result ...), and any name or code that appears in a card's value, display, reason or policy field (teammate_id,
// "vs PER"), or in a query_data result. Names in `card.value` such as race.winner "VER" count the same way.
//
// When a mention is flagged: a driver (or team) name that is in the entity table, is supported by no card, and is not
// excused. Excused:
//   - the entity is supported (any alias: "Verstappen", "Max Verstappen", "Max", "VER", "Mad Max" are one entity);
//   - the surface is ambiguous (Kimi = RAI or ANT) and any of its entities is supported;
//   - the entity is named in the question AND the sentence refuses or negates ("no card for Hamilton", "Hamilton did not
//     win"), so the assistant can say what it cannot answer. A question name stated as a plain fact is still flagged;
//   - it sits inside a bracketed citation or an id token (those are ids, not prose).
// Wrong race (wrongRace): when the current question names one race (a year plus a race alias that matches exactly one
// race: "Bahrain 2024" -> 2024_1) and the answer cites, by id, a card scoped to a different race_id, the citation is
// struck with a note ("Asked about Bahrain Grand Prix 2024, but the cards are for 2024_4 Japanese Grand Prix"). With no
// such citation, the answer as a whole is flagged (empty text, nothing to strike) when there are race-scoped cards, none
// of them for the race asked about, and no query result. Not flagged: a question with no year, two years, or an alias
// shared by several races.
// Not checked at all: drivers when no card or result names any driver, teams when none names any team. With nothing to
// compare against (an explain_page answer that lists example drivers) there is no contradiction to find. This is a
// deliberate gap: a name invented with zero driver cards is not caught here (the numbers it comes with still are).
// Not matched: surfaces under 4 letters, a small stop list of aliases that are ordinary words ("Max", "Stake", "Alfa"),
// and a short (under 6 letters) single-word alias not written with a capital ("lando" is fine as "Lando" only).
// Case, accents and a trailing possessive or plural s ("Verstappen's", "verstappens", "max verstappens") are ignored. A 3-letter code is matched only in capitals.
import type { Card } from './cards/card.types'
import type { FactCard } from './honesty/checker'
import type { EntityRow } from './listValues'

type CardLike = Card | FactCard

export interface NameSources {
  cards?: readonly CardLike[]
  /** Cards behind earlier shown answers: they support names, and are not held to this question's race. */
  priorCards?: readonly CardLike[]
  results?: readonly unknown[]
  /** The question and earlier questions: names the user typed. */
  texts?: readonly string[]
  /** Entity rows; only domain driver and constructor are used. Absent or empty: the check is off. */
  entities?: readonly EntityRow[]
}

export interface UngroundedName {
  /** 'name': a driver or team no card supports. 'race': a cited card for a different race than the question names. */
  kind: 'name' | 'race'
  /** The text as written in the answer. */
  text: string
  index: number
  /** Display name of the entity the text names. */
  entity: string
  /** The codes of the same kind the cards do name (VER), at most 4. */
  cardSays: string[]
  /** For the drawer and the repair message: "Names Lewis Hamilton, but the card says VER". */
  note: string
  context: string
}

interface Ent {
  key: string
  domain: 'driver' | 'constructor'
  code: string
  display: string
}

interface Matcher {
  ents: Map<string, Ent>
  bySurface: Map<string, Set<string>>
  nameRx: RegExp | null
  codeKeys: Map<string, string>
  /** Whole-string lookup for scope ids and field values (any length, no stop list): "RB", "Red Bull Racing", "VER". */
  whole: Map<string, Set<string>>
}

const STOP_SURFACES = new Set(['max', 'stake', 'alfa', 'rb', 'hulk', 'iceman'])
const REFUSAL = /\b(no|not|never|cannot|unable|without|neither|nor|instead|asked)\b|n['’]t\b/i
const BRACKET_CITE = /\[[^\]\n]{0,160}\]/g
const ID_TOKEN = /\b[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+:[A-Za-z0-9_:.*-]+/g

/** Lowercase and strip accents, one output char per input char so indices stay valid. */
function fold(s: string): string {
  let out = ''
  for (const ch of s) {
    const f = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    out += f.length === ch.length ? f : ch
  }
  return out
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const SEP = '[\\s_\\u00a0\\u202f]+'

const cache = new WeakMap<readonly EntityRow[], Matcher>()

function matcherFor(entities: readonly EntityRow[]): Matcher {
  const hit = cache.get(entities)
  if (hit) return hit
  const ents = new Map<string, Ent>()
  const bySurface = new Map<string, Set<string>>()
  const codeKeys = new Map<string, string>()
  const whole = new Map<string, Set<string>>()
  const addWhole = (surface: string, key: string) => {
    const f = fold(surface).replace(/[\s_]+/g, ' ').trim()
    if (!f) return
    let set = whole.get(f)
    if (!set) whole.set(f, (set = new Set()))
    set.add(key)
  }
  const add = (surface: string, key: string) => {
    const f = fold(surface).replace(/[\s_]+/g, ' ').trim()
    if (f.length < 4 || STOP_SURFACES.has(f)) return
    let set = bySurface.get(f)
    if (!set) bySurface.set(f, (set = new Set()))
    set.add(key)
  }
  for (const e of entities) {
    if (e.domain !== 'driver' && e.domain !== 'constructor') continue
    const key = `${e.domain}:${e.code}`
    const display = e.display.replace(/\s*\([A-Z0-9]{2,4}\)\s*$/, '')
    ents.set(key, { key, domain: e.domain, code: e.code, display })
    add(display, key)
    addWhole(display, key)
    addWhole(e.code, key)
    for (const a of e.aliases) {
      add(a, key)
      addWhole(a, key)
    }
    if (e.domain === 'constructor') add(e.code, key)
    if (e.domain === 'driver' && /^[A-Z]{3}$/.test(e.code)) codeKeys.set(e.code, key)
  }
  const surfaces = [...bySurface.keys()].sort((a, b) => b.length - a.length)
  const nameRx = surfaces.length
    ? new RegExp(`(?<![a-z0-9])(${surfaces.map((s) => s.split(' ').map(esc).join(SEP)).join('|')})(?:['\\u2019]?s)?(?![a-z0-9])`, 'g')
    : null
  const m: Matcher = { ents, bySurface, nameRx, codeKeys, whole }
  cache.set(entities, m)
  return m
}

interface Mention {
  index: number
  text: string
  keys: string[]
}

/** Entity mentions in `text`, longest surface first, skipping citations and id tokens. */
function mentionsIn(text: string, m: Matcher): Mention[] {
  const blanked = (s: string, rx: RegExp) => s.replace(rx, (x) => ' '.repeat(x.length))
  const t = blanked(blanked(text, BRACKET_CITE), ID_TOKEN)
  const out: Mention[] = []
  if (m.nameRx) {
    const f = fold(t)
    for (const x of f.matchAll(m.nameRx)) {
      const surface = x[1]
      const raw = t.slice(x.index, x.index + surface.length)
      // Matching ignores case, accents and a trailing possessive or plural s ("verstappens", "Verstappen's").
      // A short one-word alias is a name only when capitalised ("Lando", not "lando"); a long one ("hamilton") is
      // distinctive enough in any case.
      if (!/\s/.test(raw) && raw.length < 6 && !/^\p{Lu}/u.test(raw)) continue
      const norm = surface.replace(/[\s_\u00a0\u202f]+/g, ' ')
      const keys = m.bySurface.get(norm)
      if (keys) out.push({ index: x.index, text: raw, keys: [...keys] })
    }
  }
  for (const x of t.matchAll(/(?<![A-Za-z0-9])[A-Z]{3}(?![A-Za-z0-9])/g)) {
    const key = m.codeKeys.get(x[0])
    if (key) out.push({ index: x.index, text: x[0], keys: [key] })
  }
  return out.sort((a, b) => a.index - b.index)
}

function stringsOf(v: unknown, into: string[], depth = 0): void {
  if (depth > 8) return
  if (typeof v === 'string') into.push(v)
  else if (Array.isArray(v)) for (const x of v) stringsOf(x, into, depth + 1)
  else if (v && typeof v === 'object') for (const x of Object.values(v)) stringsOf(x, into, depth + 1)
}

/** Add the entities a whole string names (a scope id such as "RB" or "red_bull_racing", a field value "VER"). */
function addWhole(s: string, m: Matcher, into: Set<string>): void {
  for (const k of m.whole.get(fold(s).replace(/[\s_]+/g, ' ').trim()) ?? []) into.add(k)
}

/** Entity keys a card supports: its scope ids, and every name or code in its text fields. */
function supportedBy(c: CardLike, m: Matcher, into: Set<string>): void {
  const o = c as Record<string, unknown>
  const scope = (o.scope ?? {}) as Record<string, unknown>
  if (typeof scope.driver_id === 'string') addWhole(scope.driver_id, m, into)
  if (typeof scope.constructor_id === 'string') addWhole(scope.constructor_id, m, into)
  const strs: string[] = []
  for (const f of ['value', 'display', 'unavailable_reason', 'held_reason', 'policy_fields']) stringsOf(o[f], strs)
  // FactCard flattens policy fields onto the card (teammate_id ...): read the string fields that name entities.
  if (typeof o.teammate_id === 'string') strs.push(o.teammate_id)
  for (const s of strs) {
    for (const x of mentionsIn(s, m)) for (const k of x.keys) into.add(k)
    if (s.length <= 40) addWhole(s, m, into)
  }
}

function sentenceAround(text: string, at: number): string {
  let start = 0
  for (const x of text.matchAll(/(?<=[.!?])\s+|\n/g)) {
    if (x.index + x[0].length <= at) start = x.index + x[0].length
    else break
  }
  const rest = text.slice(at)
  const end = rest.search(/[.!?](?:\s|$)|\n/)
  return text.slice(start, end < 0 ? text.length : at + end + 1)
}

/** Driver and team mentions in `text`, as entity keys. */
export function namesMentioned(text: string, entities: readonly EntityRow[] | undefined): { text: string; index: number; keys: string[] }[] {
  return entities?.length ? mentionsIn(text, matcherFor(entities)) : []
}

/** The entity keys the cards support (their scopes, and every name or code in their text fields). */
export function namesSupported(cards: readonly CardLike[], entities: readonly EntityRow[] | undefined): Set<string> {
  const out = new Set<string>()
  if (entities?.length) for (const c of cards) supportedBy(c, matcherFor(entities), out)
  return out
}

/** Race codes whose name or alias `text` mentions, with or without a year: "Bahrain" is every Bahrain race. */
export function racesMentioned(text: string, entities: readonly EntityRow[] | undefined): string[] {
  const q = ` ${fold(text).replace(/[^a-z0-9]+/g, ' ')} `
  return (entities ?? [])
    .filter((e) => e.domain === 'race')
    .filter((e) =>
      [e.display.replace(/^\d{4}\s+/, '').replace(/\s*\(round \d+\)\s*$/i, ''), ...e.aliases].some((n) => {
        const f = fold(n).replace(/[^a-z0-9]+/g, ' ').trim()
        return f.length >= 4 && q.includes(` ${f} `)
      }),
    )
    .map((e) => e.code)
}

/**
 * Driver and team names in `answer` that no card or result supports. Empty means grounded, or nothing to compare with.
 * AX-14 calls the same function at render time (AnswerView.pieces).
 */
export function findUngroundedNames(answer: string, sources: NameSources): UngroundedName[] {
  if (!sources.entities?.length) return []
  return [...driverTeamNames(answer, sources), ...miscoded(answer, sources), ...uncreditedWinner(answer, sources), ...wrongRace(answer, sources)].sort((a, b) => a.index - b.index)
}

/** "Lando Norris (VER)": a driver written against another driver's code, whichever of the two the cards support. */
function miscoded(answer: string, sources: NameSources): UngroundedName[] {
  const m = matcherFor(sources.entities ?? [])
  const mentions = mentionsIn(answer, m).filter((x) => x.keys.every((k) => m.ents.get(k)?.domain === 'driver'))
  const isCode = (x: Mention) => /^[A-Z]{3}$/.test(x.text)
  const out: UngroundedName[] = []
  for (let i = 1; i < mentions.length; i++) {
    const [a, b] = [mentions[i - 1], mentions[i]]
    if (isCode(a) === isCode(b) || a.keys.some((k) => b.keys.includes(k))) continue
    // Only the "Name (CODE)" and "CODE (Name)" forms, with nothing but markdown between.
    if (!/^(?:['\u2019]s)?[*_\s]*\([*_\s]*$/.test(answer.slice(a.index + a.text.length, b.index)) || !/^[*_\s]*\)/.test(answer.slice(b.index + b.text.length))) continue
    const [name, code] = isCode(a) ? [b, a] : [a, b]
    const entity = m.ents.get(name.keys[0])?.display ?? name.text
    out.push({
      kind: 'name',
      text: name.text,
      index: name.index,
      entity,
      cardSays: [code.text],
      note: `Writes ${entity} as ${code.text}, which is another driver`,
      context: answer.slice(Math.max(0, a.index - 40), b.index + b.text.length + 40).replace(/\s+/g, ' ').trim(),
    })
  }
  return out
}

/**
 * An answer that cites a race winner card and names neither its driver nor its team has put someone else in their
 * place, possibly a name the entity table does not hold ("V. Verde"), which the other checks cannot see.
 */
function uncreditedWinner(answer: string, sources: NameSources): UngroundedName[] {
  const m = matcherFor(sources.entities ?? [])
  let named: Set<string> | null = null
  const out: UngroundedName[] = []
  for (const c of sources.cards ?? []) {
    const id = (c as { id?: unknown }).id
    if (typeof id !== 'string' || !id.startsWith('race.winner:') || !new RegExp(`${esc(id)}(?![0-9])`).test(answer)) continue
    const winner = new Set<string>()
    supportedBy(c, m, winner)
    if (!winner.size) continue
    named ??= new Set(mentionsIn(answer, m).flatMap((x) => x.keys))
    if ([...winner].some((k) => named!.has(k))) continue
    const codes = [...winner].filter((k) => m.ents.get(k)?.domain === 'driver').map((k) => m.ents.get(k)!.code)
    const says = codes.length ? codes : [...winner].map((k) => m.ents.get(k)?.code ?? k)
    out.push({
      kind: 'name',
      text: '',
      index: answer.length,
      entity: says[0],
      cardSays: says.slice(0, 4),
      note: `Cites the race winner card without naming its winner, ${says[0]}`,
      context: '',
    })
  }
  return out
}

/** The race the current question names, when exactly one race of its one season matches: "Bahrain 2024" -> 2024_1. */
export function raceNamedIn(question: string, entities: readonly EntityRow[]): { code: string; label: string } | null {
  const years = [...new Set([...question.matchAll(/(?<!\d)(20[12]\d)(?!\d)/g)].map((x) => x[1]))]
  if (years.length !== 1) return null
  const q = fold(question).replace(/[^a-z0-9]+/g, ' ')
  const hits = entities.filter((e) => {
    if (e.domain !== 'race' || !e.code.startsWith(`${years[0]}_`)) return false
    const names = [e.display.replace(/^\d{4}\s+/, '').replace(/\s*\(round \d+\)\s*$/i, ''), ...e.aliases]
    return names.some((n) => {
      const f = fold(n).replace(/[^a-z0-9]+/g, ' ').trim()
      return f.length >= 4 && ` ${q} `.includes(` ${f} `)
    })
  })
  if (hits.length !== 1) return null
  return { code: hits[0].code, label: hits[0].display.replace(/^\d{4}\s+/, '').replace(/\s*\(round \d+\)\s*$/i, '') }
}

/** Cards of a different race than the question names: each one the answer cites by id, else the answer as a whole. Conservative: needs one resolvable race in the question. */
function wrongRace(answer: string, sources: NameSources): UngroundedName[] {
  const q = sources.texts?.[0]
  if (!q || !sources.entities) return []
  const asked = raceNamedIn(q, sources.entities)
  if (!asked) return []
  const flag = (rid: string, text: string, index: number): UngroundedName => {
    const other = sources.entities?.find((e) => e.domain === 'race' && e.code === rid)
    const otherName = other ? other.display.replace(/^\d{4}\s+/, '').replace(/\s*\(round \d+\)\s*$/i, '') : ''
    return {
      kind: 'race',
      text,
      index,
      entity: asked.label,
      cardSays: [rid],
      note: `Asked about ${asked.label} ${asked.code.slice(0, 4)}, but the cards are for ${rid}${otherName ? ` ${otherName}` : ''}`,
      context: answer.slice(Math.max(0, index - 40), index + text.length + 40).replace(/\s+/g, ' ').trim(),
    }
  }
  const out: UngroundedName[] = []
  const otherRaces: string[] = []
  let askedSeen = false
  for (const c of sources.cards ?? []) {
    const id = (c as { id?: unknown }).id
    const rid = ((c as { scope?: { race_id?: unknown } }).scope ?? {}).race_id
    if (typeof id !== 'string' || typeof rid !== 'string') continue
    if (rid === asked.code) {
      askedSeen = true
      continue
    }
    otherRaces.push(rid)
    const at = answer.indexOf(id)
    if (at >= 0) out.push(flag(rid, id, at))
  }
  // Nothing cited, and nothing at all for the race asked about: the whole answer rests on another race.
  if (!out.length && !askedSeen && otherRaces.length && !sources.results?.length) out.push(flag(otherRaces[0], '', answer.length))
  return out
}

function driverTeamNames(answer: string, sources: NameSources): UngroundedName[] {
  if (!sources.entities?.length) return []
  const m = matcherFor(sources.entities)
  const supported = new Set<string>()
  for (const c of [...(sources.cards ?? []), ...(sources.priorCards ?? [])]) supportedBy(c, m, supported)
  for (const r of sources.results ?? []) {
    const strs: string[] = []
    stringsOf(r, strs)
    for (const s of strs) {
      for (const x of mentionsIn(s, m)) for (const k of x.keys) supported.add(k)
      if (s.length <= 40) addWhole(s, m, supported)
    }
  }
  const asked = new Set<string>()
  for (const t of sources.texts ?? []) for (const x of mentionsIn(t, m)) for (const k of x.keys) asked.add(k)

  const have = (domain: Ent['domain']) => [...supported].filter((k) => m.ents.get(k)?.domain === domain)
  const bad: UngroundedName[] = []
  for (const x of mentionsIn(answer, m)) {
    const ents = x.keys.map((k) => m.ents.get(k)).filter((e): e is Ent => !!e)
    const domain = ents[0]?.domain
    if (!domain) continue
    const same = have(domain)
    if (same.length === 0) continue // nothing of this kind to compare with
    if (ents.some((e) => supported.has(e.key))) continue
    if (ents.some((e) => asked.has(e.key)) && REFUSAL.test(sentenceAround(answer, x.index))) continue
    const cardSays = same.map((k) => m.ents.get(k)?.code ?? k).slice(0, 4)
    const entity = ents[0].display
    bad.push({
      kind: 'name',
      text: x.text,
      index: x.index,
      entity,
      cardSays,
      note: `Names ${entity}, but the card says ${cardSays.join(', ')}`,
      context: answer.slice(Math.max(0, x.index - 40), x.index + x.text.length + 40).replace(/\s+/g, ' ').trim(),
    })
  }
  return bad
}
