// Feature search index and matcher for the command palette. Pure data + functions: no DuckDB, no fetch.
// Every shipped route needs an entry in ENTRIES (searchIndex.test.ts fails otherwise). Descriptions reuse the
// fan-facing copy from the home tiles and seo.ts; keywords are what a fan might actually type.
import { shippedRoutes } from './assistantTools'
import { pillars } from './pillars'
import { fanRoute, fanPillar } from './fanCopy'

export interface SearchEntry {
  path: string
  label: string
  pillar: string
  section: string
  description: string
  keywords: string[]
  /** Fan-mode title and hook (nav/fanCopy.ts). Matching still runs on the technical label, keywords and description. */
  fanTitle: string
  fanHook: string
  fanSection: string
}

interface Seed {
  desc: string
  kw: string[]
}

/** Common surnames and teams, mapped onto the pages where a fan would go to compare them. No data fetch. */
const DRIVER_NAMES = [
  'hamilton', 'lewis', 'russell', 'verstappen', 'max', 'norris', 'piastri', 'leclerc', 'sainz', 'alonso', 'stroll',
  'perez', 'gasly', 'ocon', 'albon', 'tsunoda', 'hulkenberg', 'magnussen', 'bottas', 'zhou', 'ricciardo', 'vettel',
  'raikkonen', 'schumacher', 'senna', 'prost', 'lawson', 'antonelli', 'bearman', 'hadjar', 'colapinto', 'bortoleto',
]
const TEAM_NAMES = [
  'red bull', 'ferrari', 'mercedes', 'mclaren', 'aston martin', 'alpine', 'williams', 'haas', 'sauber', 'alfa romeo',
  'alphatauri', 'racing bulls', 'toro rosso', 'renault', 'racing point', 'kick sauber', 'cadillac',
]

const SEEDS: Record<string, Seed> = {
  '/': { desc: 'An F1 data pipeline wired to an AI assistant, with every number linked to its source.', kw: ['home', 'start', 'overview', 'landing', 'main page'] },
  '/ghost-car': { desc: 'What would a reference constructor have scored with each driver?', kw: ['car vs driver', 'equal cars', 'equal machinery', 'what if', 'counterfactual', 'driver or car', 'who is really good'] },
  '/ghost-car/standings': { desc: 'Every driver re-ranked with the car advantage modelled out. An estimate, not a verdict.', kw: ['equal cars', 'what if the cars were equal', 'car vs driver', 'best driver', 'driver ranking', 'real best driver', 'same car', 'ghost race', 'who is the best driver', 'goat'] },
  '/ghost-car/championship': { desc: 'The season re-run with every driver in equal machinery.', kw: ['what if', 'counterfactual', 'who should have won', 'championship', 'title', 'points', 'wdc', 'season', 'standings'] },
  '/ghost-car/hidden': { desc: 'Under-rewarded drives: the results that flattered the car, or hid the driver.', kw: ['underrated', 'underrated drivers', 'overlooked', 'unlucky', 'under rewarded', 'hidden gem', 'car vs driver', 'deserved'] },
  '/lap-decomposition': { desc: 'Seven causes, one lap time: a decomposition whose terms always add up.', kw: ['car vs driver', 'why was the lap slow', 'lap time', 'breakdown', 'identity', 'where does lap time come from'] },
  '/lap-decomposition/waterfall': { desc: 'Fuel, tyres, dirty air, skill: a model decomposition whose terms always add up to the lap time.', kw: ['lap time', 'fuel', 'car vs driver', 'skill', 'breakdown', 'why was this lap slow', 'seven terms', 'decompose', 'what made the lap'] },
  '/lap-decomposition/race-lost': { desc: 'Where the gap to the winner went, in six buckets.', kw: ['race lost', 'where did the race go', 'gap to winner', 'why did he lose', 'lost time', 'pit loss', 'traffic', 'unlucky', 'bad race'] },
  '/lap-decomposition/sectors': { desc: 'Where in the corner does a driver\'s lap time actually come from?', kw: ['sectors', 'sector times', 'corners', 'corner', 'mini sectors', 'braking', 'apex', 'turn', 'slow corners', 'fast corners', 'telemetry'] },
  '/tyre-strategy': { desc: 'Degradation, cliff survival, pit strategy and recovery.', kw: ['tyres', 'tires', 'strategy', 'pit stops', 'compound'] },
  '/tyre-strategy/survival': { desc: 'How long before the cliff? How many stints in a race ran past the tyre age where the model expects it.', kw: ['tyres dying', 'tires dying', 'tyre cliff', 'cliff', 'how long do tyres last', 'tyre life', 'tyre age', 'stint length', 'survival', 'kaplan meier', 'dying tyres', 'worn tyres', 'falling off', 'when do the tyres die', 'degradation'] },
  '/tyre-strategy/degradation': { desc: 'Watch how tyre grip fades lap by lap.', kw: ['tyre deg', 'tire deg', 'degradation', 'deg', 'tyre wear', 'tyre wear', 'grip', 'pace drop', 'pace dropoff', 'tyres falling off', 'softs', 'mediums', 'hards', 'compound', 'stint'] },
  '/tyre-strategy/pit-gantt': { desc: 'Every stint as a swimlane. See who nailed the undercut and who got hung out.', kw: ['pit stops', 'pitstop', 'pit stop', 'pit', 'pitting', 'undercut', 'overcut', 'strategy', 'pit wall', 'stint', 'stops', 'one stop', 'two stop', 'gantt', 'pit window', 'pit lane'] },
  '/tyre-strategy/recovery': { desc: 'After the cliff, does the pace come back? Recovery odds by compound.', kw: ['recovery', 'after the cliff', 'pace comes back', 'tyre recovery', 'forecast', 'second wind', 'bounce back', 'compound'] },
  '/tyre-strategy/party-mode': { desc: 'The tyre story as a light show: a fun way to watch a stint.', kw: ['party', 'fun', 'animation', 'colourful', 'colorful', 'lights'] },
  '/aero': { desc: 'Dirty air cost, track evolution and field pace.', kw: ['conditions', 'aerodynamics', 'weather', 'air', 'wind'] },
  '/aero/dirty-air': { desc: 'What following another car actually costs, in tenths per lap.', kw: ['dirty air', 'following', 'following closely', 'turbulence', 'slipstream', 'stuck behind', 'tailgating', 'clean air', 'behind another car', 'cost of following', 'wake'] },
  '/aero/lap-map': { desc: 'Mapped lap by lap: where you breathe free and where the turbulence bites.', kw: ['clean air', 'dirty air', 'turbulence', 'following', 'lap map', 'air state', 'traffic', 'stuck behind', 'wake'] },
  '/aero/track-evolution': { desc: 'How the track gets faster as rubber goes down through a weekend.', kw: ['track evolution', 'rubber', 'grip', 'getting faster', 'rubbering in', 'track grip', 'weekend', 'conditions', 'green track'] },
  '/aero/field-pace': { desc: 'How the whole field stacks up on pace, from the front to the back.', kw: ['field pace', 'pace', 'field', 'midfield', 'grid spread', 'gap to the front', 'who is fastest', 'pecking order', 'qualifying', 'quali', 'grid'] },
  '/race-craft': { desc: 'Safety cars, virtual safety cars and red flags on the lap they happened.', kw: ['racing', 'incidents', 'safety car', 'flags'] },
  '/race-craft/race-control': { desc: 'Safety cars, virtual safety cars and red flags, race by race.', kw: ['safety car', 'sc', 'vsc', 'virtual safety car', 'red flag', 'yellow flag', 'flags', 'race control', 'neutralisation', 'neutralization', 'restart', 'caution', 'incident', 'crash', 'timeline', 'stoppage'] },
  '/drivers': { desc: 'Driver ratings, consistency, archetypes and circuit affinity.', kw: ['driver', 'drivers', 'pilot', 'ratings', 'compare drivers', 'driver vs driver', 'head to head', 'versus', 'teammates', ...DRIVER_NAMES] },
  '/drivers/ratings-timeline': { desc: 'How each driver\'s rating rose and fell across the eras.', kw: ['ratings', 'rating', 'driver rating', 'career', 'eras', 'era', 'peak', 'prime', 'decline', 'best ever', 'goat', 'timeline', 'over the years', 'history', ...DRIVER_NAMES] },
  '/drivers/consistency': { desc: 'Who delivers the same lap, again and again, and who is all peaks and valleys?', kw: ['consistency', 'consistent', 'mistakes', 'error prone', 'steady', 'reliable driver', 'lap to lap', 'variance', 'spread', 'metronome', ...DRIVER_NAMES] },
  '/drivers/quali-vs-race': { desc: 'One-lap Saturday pace against Sunday race pace, driver by driver.', kw: ['quali', 'qualifying', 'qualifier', 'grid', 'saturday', 'sunday', 'race pace', 'one lap pace', 'quali vs race', 'teammate', 'teammates', 'head to head', 'hamilton vs russell', ...DRIVER_NAMES] },
  '/drivers/circuit-affinity': { desc: 'The tracks where a driver consistently beats their own baseline.', kw: ['circuit', 'track', 'favourite track', 'favorite track', 'best at', 'who is fastest where', 'specialist', 'monaco', 'monza', 'spa', 'silverstone', 'suzuka', 'home race', 'affinity', ...DRIVER_NAMES] },
  '/drivers/era-translator': { desc: 'How would a driver from one era have fared in another?', kw: ['era', 'eras', 'generations', 'compare across eras', 'old vs new', 'then vs now', 'regulations', 'regs', 'translator', 'greatest of all time', 'goat', ...DRIVER_NAMES] },
  '/drivers/wet-race': { desc: 'When the spray flies, who loses the least?', kw: ['rain', 'wet', 'wet weather', 'wet race', 'rain king', 'rainmaster', 'intermediates', 'inters', 'full wets', 'slippery', 'storm', 'best in the wet', 'who is best in the wet', 'weather', 'drizzle', 'spray', 'monsoon', ...DRIVER_NAMES] },
  '/drivers/workload': { desc: 'How hard each driver works over a race: steering, braking and throttle load.', kw: ['workload', 'work rate', 'effort', 'inputs', 'steering', 'braking', 'throttle', 'physical', 'fitness', 'busy', 'heatmap', 'telemetry', ...DRIVER_NAMES] },
  '/drivers/synthetic-teammate': { desc: 'A model teammate in the same car: how does the real driver stack up?', kw: ['teammate', 'teammates', 'team mate', 'vs teammate', 'head to head', 'versus', 'driver vs driver', 'car vs driver', 'same car', 'synthetic', 'benchmark', 'hamilton vs russell', 'rivals', ...DRIVER_NAMES] },
  '/drivers/corner-skill': { desc: 'Entry, apex, exit: where in the corner does a driver\'s lap time actually come from?', kw: ['corners', 'corner', 'cornering', 'entry', 'apex', 'exit', 'braking', 'turn in', 'sectors', 'corner phase', 'skill', 'late braker', 'throttle', ...DRIVER_NAMES] },
  '/constructors': { desc: 'Structural pace and circuit interaction for every team.', kw: ['teams', 'team', 'constructor', 'constructors', 'cars', 'manufacturers', 'team vs team', ...TEAM_NAMES] },
  '/constructors/structural': { desc: 'Strip away the driver and the circuit. What\'s left is the machine.', kw: ['car pace', 'best car', 'fastest car', 'structural pace', 'machine', 'car vs driver', 'team pace', 'car performance', 'team ranking', 'pecking order', 'team strength', ...TEAM_NAMES] },
  '/constructors/circuits': { desc: 'Each team at each track against its own usual pace: a circuit by constructor heatmap.', kw: ['which teams own which tracks', 'team by track', 'track by team', 'circuit', 'circuits', 'track', 'tracks', 'heatmap', 'matrix', 'strong at', 'monza', 'spa', 'monaco', 'best car at', ...TEAM_NAMES] },
  '/constructors/team-averages': { desc: 'Season averages for each team, side by side.', kw: ['team averages', 'average', 'averages', 'team table', 'team comparison', 'compare teams', 'season', 'leaderboard', ...TEAM_NAMES] },
  '/ml': { desc: 'Degradation prediction: live simulator and model metrics. Blind test on hold.', kw: ['machine learning', 'ml', 'ai', 'model', 'models', 'predict', 'prediction', 'forecast', 'onnx', 'neural', 'the machine', 'algorithm'] },
  '/ml/blind-test': { desc: 'On hold: no predictions or scores are published.', kw: ['blind test', 'scoreboard', 'accuracy', 'predict', 'prediction', 'how good is the model', 'model score', 'holdout', 'ml', 'ai', 'validation', 'did it get it right'] },
  '/ml/simulator': { desc: 'The ONNX models running live in your browser. Pick a compound, dial the conditions, and watch the cliff.', kw: ['simulator', 'simulate', 'simulation', 'build your own stint', 'what if', 'predict', 'model', 'ml', 'ai', 'onnx', 'sandbox', 'play', 'interactive', 'tyre cliff', 'degradation', 'compound'] },
  '/ml/metrics': { desc: 'How well the models fit: error, calibration and where they struggle.', kw: ['model metrics', 'metrics', 'error', 'rmse', 'mae', 'calibration', 'accuracy', 'quantile', 'ml', 'ai', 'predict', 'model', 'performance', 'feature importance'] },
  '/query': { desc: 'Run your own SQL over the data, right in the browser.', kw: ['sql', 'query', 'queries', 'duckdb', 'database', 'data', 'tables', 'select', 'export', 'csv', 'download', 'code', 'run sql', 'raw data'] },
  '/data-quality': { desc: 'How much of the data you can trust: lap usability by race and season.', kw: ['data quality', 'quality', 'audit', 'coverage', 'missing', 'trust', 'anomalies', 'errors', 'bad laps', 'usable laps', 'accuracy', 'reliable', 'can i trust'] },
  '/how-it-works': { desc: 'How the data pipeline feeds the AI assistant, with one example answer and its sources.', kw: ['how it works', 'about', 'pipeline', 'methodology', 'method', 'assistant', 'ai assistant', 'chatbot', 'sources', 'dbt', 'data flow', 'help', 'explain'] },
  '/roadmap': { desc: 'Features designed but not yet shipped, and the data each one is waiting on.', kw: ['roadmap', 'coming soon', 'upcoming', 'planned', 'future', 'not yet', 'overtakes', 'overtaking', 'drs', 'energy', 'ers', 'telemetry', 'penalties', 'stewards', 'wind', 'altitude', 'what is next'] },
}

const SECTION_BY_PILLAR = new Map(pillars.map((p) => [p.id, p.label]))

export const searchEntries: SearchEntry[] = shippedRoutes
  .filter((r) => SEEDS[r.path])
  .map((r) => ({
    path: r.path,
    label: r.label,
    pillar: r.pillar,
    section: SECTION_BY_PILLAR.get(r.pillar) ?? r.label,
    description: SEEDS[r.path].desc,
    keywords: SEEDS[r.path].kw,
    fanTitle: fanRoute(r.path)?.title ?? r.label,
    fanHook: fanRoute(r.path)?.hook ?? SEEDS[r.path].desc,
    fanSection: fanPillar(r.pillar)?.label ?? SECTION_BY_PILLAR.get(r.pillar) ?? r.label,
  }))

/** Paths that ship (per routes.ts) with no seed: the test asserts this is empty. */
export function missingSearchPaths(): string[] {
  return shippedRoutes.filter((r) => !SEEDS[r.path]).map((r) => r.path)
}

/** Seeds whose route no longer ships (stale entries). */
export function staleSearchPaths(): string[] {
  const shipped = new Set(shippedRoutes.map((r) => r.path))
  return Object.keys(SEEDS).filter((p) => !shipped.has(p))
}

/** Popular entry points shown when the query is empty. */
export const suggestedPaths: readonly string[] = [
  '/ghost-car/standings',
  '/drivers/wet-race',
  '/tyre-strategy/pit-gantt',
  '/tyre-strategy/survival',
  '/race-craft/race-control',
  '/lap-decomposition/waterfall',
  '/ml/simulator',
  '/query',
]

// ---------------------------------------------------------------- normalisation

const SPELLING = new Map<string, string>(Object.entries({
  tire: 'tyre', tires: 'tyres', tired: 'tyred', colour: 'color', colours: 'colors', colourful: 'colorful',
  analyse: 'analyze', analyses: 'analyzes', favourite: 'favorite', favourites: 'favorites', neutralisation: 'neutralization',
  centre: 'center', metre: 'meter', pitstop: 'pit stop', pitstops: 'pit stops', quali: 'qualifying', qualifier: 'qualifying',
  qualifiers: 'qualifying', deg: 'degradation', degrade: 'degradation', degrading: 'degradation', wets: 'wet', raining: 'rain',
  rainy: 'rain', rains: 'rain', drivers: 'driver', safetycar: 'safety car', tyres: 'tyre', stops: 'stop', sc: 'safety car',
  teammates: 'teammate', mate: 'teammate', vs: 'versus', v: 'versus',
}))

const STOP = new Set([
  'a', 'an', 'the', 'who', 'whos', 'who\'s', 'what', 'whats', 'which', 'where', 'when', 'how', 'is', 'are', 'was', 'were', 'do', 'does',
  'did', 'in', 'on', 'at', 'of', 'to', 'for', 'and', 'or', 'my', 'me', 'i', 'it', 'its', 'best', 'show', 'find', 'see', 'about', 'with',
  'versus', 'vs', 'v', 'should', 'can', 'there', 'this', 'that', 'be', 'has', 'have', 'been', 'get', 'go',
])

function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 4 && w.endsWith('ing')) return w.slice(0, -3)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

/** Lowercase, drop punctuation, apply UK/US + synonym spelling map, return every word. */
function words(s: string): string[] {
  const out: string[] = []
  for (const raw of s.toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)) {
    if (!raw) continue
    const mapped = SPELLING.get(raw) ?? raw
    for (const m of mapped.split(' ')) out.push(stem(m))
  }
  return out
}

/** Content words only (stopwords removed), as stems. */
function terms(s: string): string[] {
  const raw = s.toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)
  const kept = raw.filter((w) => !STOP.has(w))
  return words((kept.length ? kept : raw).join(' '))
}

const phrase = (s: string) => words(s).join(' ')

/** Damerau-style edit distance (insert, delete, substitute, transpose) with an early exit above `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

// ---------------------------------------------------------------- ranking

/** Tier weights: exact label > synonym/keyword > description > fuzzy. */
const W = { label: 100, keyword: 70, desc: 35, fuzzy: 20, prefix: 0.85 }

interface Prepared {
  entry: SearchEntry
  label: string
  labelWords: Set<string>
  kwPhrases: string[]
  kwWords: Set<string>
  descWords: Set<string>
  fuzzyPool: string[]
}

const prepared: Prepared[] = searchEntries.map((entry) => {
  const labelWords = new Set(words(entry.label).filter((w) => !STOP.has(w)))
  const kwPhrases = entry.keywords.map(phrase)
  const kwWords = new Set(kwPhrases.flatMap((p) => p.split(' ')).filter((w) => !STOP.has(w)))
  const descWords = new Set(words(entry.description).filter((w) => !STOP.has(w) && w.length > 2))
  return {
    entry, label: phrase(entry.label), labelWords, kwPhrases, kwWords, descWords,
    fuzzyPool: [...new Set([...labelWords, ...kwWords])].filter((w) => w.length >= 4),
  }
})

function tokenScore(tok: string, p: Prepared): number {
  if (p.labelWords.has(tok)) return W.label
  if (p.kwWords.has(tok)) return W.keyword
  if (p.descWords.has(tok)) return W.desc
  if (tok.length >= 2) {
    // Prefix while typing ("pit g", "dirt").
    for (const w of p.labelWords) if (w.startsWith(tok)) return W.label * W.prefix
    for (const w of p.kwWords) if (w.startsWith(tok)) return W.keyword * W.prefix
    for (const w of p.descWords) if (w.startsWith(tok)) return W.desc * W.prefix
  }
  if (tok.length >= 4) {
    const max = tok.length >= 8 ? 2 : 1
    let best = max + 1
    for (const w of p.fuzzyPool) {
      const dist = editDistance(tok, w, max)
      if (dist < best) best = dist
      if (best === 0) break
    }
    if (best <= max) return W.fuzzy * (best === 1 ? 1 : 0.7)
  }
  return 0
}

export interface SearchHit {
  entry: SearchEntry
  score: number
}

export function search(query: string, limit = 8): SearchHit[] {
  const q = query.trim()
  if (!q) return []
  const toks = terms(q)
  if (!toks.length) return []
  const qPhrase = phrase(q)
  const need = toks.length <= 2 ? toks.length : Math.ceil(toks.length * 0.6)
  const hits: SearchHit[] = []
  for (const p of prepared) {
    let sum = 0
    let matched = 0
    for (const t of toks) {
      const s = tokenScore(t, p)
      if (s > 0) { matched++; sum += s }
    }
    if (matched < need) continue
    let score = sum / toks.length
    if (p.label === qPhrase) score += 120
    else if (p.label.startsWith(qPhrase)) score += 50
    else if (p.label.includes(qPhrase)) score += 30
    if (p.kwPhrases.includes(qPhrase)) score += 60
    else if (qPhrase.length >= 3 && p.kwPhrases.some((k) => k.includes(qPhrase) || (k.length >= 4 && qPhrase.includes(k)))) score += 25
    // Section roots are good fallbacks but should not beat a specific page on a tie.
    if (p.entry.path.split('/').length <= 2 && p.entry.path !== '/' && p.label !== qPhrase) score -= 6
    hits.push({ entry: p.entry, score })
  }
  hits.sort((a, b) => b.score - a.score || a.entry.path.localeCompare(b.entry.path))
  return hits.slice(0, limit)
}

export function suggestions(): SearchEntry[] {
  return suggestedPaths.map((p) => searchEntries.find((e) => e.path === p)).filter((e): e is SearchEntry => !!e)
}
