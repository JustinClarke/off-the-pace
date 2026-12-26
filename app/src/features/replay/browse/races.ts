// Pure helpers behind the race browser and the lobby: search, season grouping, the featured rule, tags, the grid.
// Nothing here reads a result field, except resultRows(), which only runs after "Show the result" is pressed.
import { startOf } from '../core/start'
import type { CameraView, DriverInfo, Journey, RaceData, RaceIndexEntry } from '../core/types'

// ── search ────────────────────────────────────────────────────────────────
/** Lower case, no accents: "São Paulo" → "sao paulo". */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Other everyday names for a country, so "usa" and "uk" work whichever name the data uses. */
const COUNTRY_ALIASES: string[][] = [
  ['united states', 'usa', 'us', 'america'],
  ['united kingdom', 'great britain', 'uk', 'england', 'britain'],
  ['netherlands', 'holland'],
  ['united arab emirates', 'uae', 'abu dhabi'],
]

export function searchWords(r: RaceIndexEntry): string[] {
  const country = fold(r.country)
  const extra = COUNTRY_ALIASES.filter((names) => names.includes(country)).flat()
  return fold([r.name, r.circuit, r.country, r.season, ...extra, ...raceTags(r).map((t) => t.label)].join(' '))
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/** Every typed word must start a word of the race; four letters or more may match inside one ("ring"). */
export function searchRaces(races: RaceIndexEntry[], query: string): RaceIndexEntry[] {
  const tokens = fold(query).split(/[^a-z0-9]+/).filter(Boolean)
  if (!tokens.length) return races
  return races.filter((r) => {
    const words = searchWords(r)
    return tokens.every((t) => words.some((w) => w.startsWith(t) || (t.length >= 4 && w.includes(t))))
  })
}

// ── seasons ───────────────────────────────────────────────────────────────
export interface SeasonGroup { season: number; races: RaceIndexEntry[] }

/** Newest season first, races in calendar order inside it. */
export function groupBySeason(races: RaceIndexEntry[]): SeasonGroup[] {
  const by = new Map<number, RaceIndexEntry[]>()
  for (const r of races) by.set(r.season, [...(by.get(r.season) ?? []), r])
  return [...by.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([season, list]) => ({ season, races: [...list].sort((a, b) => a.round - b.round) }))
}

/** A few races a season: one flowing wall. Many: a row block per season with a jump bar. */
export function isDense(groups: SeasonGroup[]): boolean {
  const n = groups.reduce((s, g) => s + g.races.length, 0)
  return groups.length > 0 && (n > 24 || n / groups.length >= 6)
}

// ── featured ──────────────────────────────────────────────────────────────
export interface Featured { race: RaceIndexEntry; rule: string }

/**
 * The one suggested race, by a rule we can state: the shortest with a safety car and no red flag (a stoppage makes
 * the length misleading). Falls back to the shortest of all. Ties go to the newest.
 */
export function featuredRace(races: RaceIndexEntry[]): Featured | null {
  const shortest = (list: RaceIndexEntry[]) =>
    [...list].sort((a, b) => a.durationS - b.durationS || b.date.localeCompare(a.date))[0]
  const eligible = races.filter((r) => r.safetyCars > 0 && r.redFlags === 0)
  if (eligible.length) return { race: shortest(eligible), rule: 'The shortest race here with a safety car and no stoppage.' }
  return races.length ? { race: shortest(races), rule: 'The shortest race here.' } : null
}

// ── facts and wording ─────────────────────────────────────────────────────
export interface RaceTag { kind: 'wet' | 'sc' | 'red'; label: string }

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function raceTags(r: Pick<RaceIndexEntry, 'wet' | 'safetyCars' | 'redFlags'>): RaceTag[] {
  const tags: RaceTag[] = []
  if (r.wet) tags.push({ kind: 'wet', label: 'Rain' })
  if (r.safetyCars > 0) tags.push({ kind: 'sc', label: plural(r.safetyCars, 'safety car') })
  if (r.redFlags > 0) tags.push({ kind: 'red', label: plural(r.redFlags, 'red flag') })
  return tags
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "4 August 2019", or "4 Aug" when short. Reads the string, so no time zone can move the day. */
export function formatDate(iso: string, short = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  const month = m && MONTHS[Number(m[2]) - 1]
  if (!m || !month) return iso
  return short ? `${Number(m[3])} ${month.slice(0, 3)}` : `${Number(m[3])} ${month} ${m[1]}`
}

/** "1 h 35 min", "12 min", "45 s". */
export function formatDuration(s: number): string {
  if (s < 60) return `${Math.max(1, Math.round(s))} s`
  const min = Math.round(s / 60)
  const h = Math.floor(min / 60)
  return h ? `${h} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`
}

/** Never break a line inside "Grand Prix". */
export const keepGp = (name: string) => name.replace(/Grand Prix/, 'Grand\u00a0Prix')

/** Splits "Lewis Hamilton" so the surname can carry the weight. */
export function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/)
  return parts.length < 2 ? { first: '', last: name.trim() } : { first: parts[0], last: parts.slice(1).join(' ') }
}

/** "The starting grid. Pick a driver and the lights go out." */
export const gridHint = (race: Pick<RaceData, 'moments'>) => `The starting grid. Pick a driver and ${startOf(race).cue}.`

/** Conditions at the start, from the weather reading nearest to it. */
export function conditions(race: Pick<RaceData, 'weather'>, wet: boolean | null): string[] {
  const out: string[] = []
  const rained = wet ?? race.weather.some((w) => w.rain)
  if (race.weather.length || wet !== null) out.push(rained ? 'Rain during the race' : 'Dry')
  const w = [...race.weather].sort((a, b) => Math.abs(a.t) - Math.abs(b.t))[0]
  if (w && w.track !== null) out.push(`Track ${Math.round(w.track)} °C at the start`)
  return out
}

/** Seconds a journey takes to watch, at the speed each step plays. */
export function journeySeconds(j: Pick<Journey, 'steps'>): number {
  return j.steps.reduce((s, x) => s + Math.max(0, x.tEnd - x.t) / (x.speed > 0 ? x.speed : 1), 0)
}

// ── the starting grid ─────────────────────────────────────────────────────
export interface GridLayout {
  /** Grid places in order, two to a row. null = that place was empty. */
  slots: (DriverInfo | null)[]
  pitLane: DriverInfo[]
  unknown: DriverInfo[]
}

export function gridLayout(drivers: DriverInfo[]): GridLayout {
  const placed = drivers.filter((d) => d.grid !== null && d.grid > 0).sort((a, b) => a.grid! - b.grid!)
  const last = placed.length ? placed[placed.length - 1].grid! : 0
  const unique = new Set(placed.map((d) => d.grid)).size === placed.length
  let slots: (DriverInfo | null)[] = placed
  if (unique && last <= drivers.length + 2) {
    slots = Array.from({ length: last }, () => null)
    for (const d of placed) slots[d.grid! - 1] = d
  }
  return {
    slots,
    pitLane: drivers.filter((d) => d.grid === 0),
    unknown: drivers.filter((d) => d.grid === null),
  }
}

/** Without data there is no seat to ride in. */
export const canRide = (d: DriverInfo) => d.hasTelemetry

/** Whose car "watch along" opens in: the visitor's favourite if there is one to ride in, else the front of the grid. */
export function defaultDriver(drivers: DriverInfo[], favourite: string | null): string | null {
  const open = drivers.filter(canRide)
  if (favourite && open.some((d) => d.code === favourite)) return favourite
  const { slots, pitLane, unknown } = gridLayout(open)
  return ([...slots, ...pitLane, ...unknown].find(Boolean) ?? null)?.code ?? null
}

// ── links ─────────────────────────────────────────────────────────────────
export const lobbyPath = (raceId: string) => `/races/${raceId}`

export function watchPath(raceId: string, p: { driver?: string | null; view?: CameraView; journey?: string; sync?: boolean; t?: number }): string {
  const q = new URLSearchParams()
  if (p.driver) q.set('driver', p.driver)
  if (p.view) q.set('view', p.view)
  if (p.journey) q.set('journey', p.journey)
  if (p.t !== undefined) q.set('t', String(Math.round(p.t)))
  if (p.sync) q.set('sync', '1')
  const s = q.toString()
  return `/races/${raceId}/watch${s ? `?${s}` : ''}`
}

// ── continue watching ─────────────────────────────────────────────────────
/** Written by the player to localStorage. */
export interface LastWatched { raceId: string; driver: string; t: number; lap: number; savedAt: number | string }
export const LAST_KEY = 'rp-last'

/** Stored values are untrusted: anything malformed is treated as absent. */
export function parseLast(raw: string | null): LastWatched | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<LastWatched> | null
    if (!v || typeof v.raceId !== 'string' || typeof v.driver !== 'string' || !/^[A-Z]{3}$/.test(v.driver)) return null
    if (typeof v.t !== 'number' || !Number.isFinite(v.t) || typeof v.lap !== 'number' || !Number.isFinite(v.lap)) return null
    return { raceId: v.raceId, driver: v.driver, t: v.t, lap: v.lap, savedAt: v.savedAt ?? 0 }
  } catch {
    return null
  }
}

export function readLast(): LastWatched | null {
  try { return parseLast(localStorage.getItem(LAST_KEY)) } catch { return null }
}

// ── the result: SPOILERS ──────────────────────────────────────────────────
export interface ResultRow { code: string; name: string; team: string; color: string; finish: number | null; status: string }

export function resultRows(drivers: DriverInfo[]): ResultRow[] {
  return [...drivers]
    .sort((a, b) => (a.finish ?? 99) - (b.finish ?? 99))
    .map(({ code, name, team, color, finish, status }) => ({ code, name, team, color, finish, status }))
}

// ── the circuit line ──────────────────────────────────────────────────────
/**
 * The index stores a circuit as a few dozen straight pieces. Round each joint through its point, leaning towards the
 * longer side so straights stay straight. Anything but a plain closed M/L path is drawn as it is.
 */
export function smooth(path: string): string {
  if (!/^M[-\d. ,L]+Z$/.test(path)) return path
  const n = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
  const p = Array.from({ length: n.length >> 1 }, (_, i) => [n[i * 2], n[i * 2 + 1]])
  if (p.length < 4) return path
  const at = (i: number) => p[(i + p.length) % p.length]
  const handles = p.map(([x, y], i) => {
    const [ax, ay] = at(i - 1)
    const [bx, by] = at(i + 1)
    const chord = Math.hypot(bx - ax, by - ay) || 1
    const h = (Math.min(Math.hypot(x - ax, y - ay), Math.hypot(bx - x, by - y)) * 0.36) / chord
    return [(bx - ax) * h, (by - ay) * h]
  })
  const f = (v: number) => v.toFixed(2)
  const curves = p.map(([x, y], i) => {
    const j = (i + 1) % p.length
    const [[x2, y2], [hx, hy], [kx, ky]] = [p[j], handles[i], handles[j]]
    return `C${f(x + hx)} ${f(y + hy)} ${f(x2 - kx)} ${f(y2 - ky)} ${f(x2)} ${f(y2)}`
  })
  return `M${f(p[0][0])} ${f(p[0][1])}${curves.join('')}Z`
}
