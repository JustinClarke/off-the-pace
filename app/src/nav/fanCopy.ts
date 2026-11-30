// Fan-facing copy, keyed by pillar id and by route path. Pillar ids and paths are unchanged; this file only
// supplies friendlier labels, question-style titles and one-line hooks for Fan mode. Engineer mode never reads it.
// Honesty rule: model outputs are estimates. Never write "pure skill", "pure pace", "really fastest", "proves" or "causes".

export interface FanGroup {
  id: 'drivers' | 'teams' | 'race' | 'hood'
  /** Small-caps heading in the Fan sidebar. */
  heading: string
  /** Rendered quieter. */
  quiet?: boolean
  pillars: string[]
}

/** Fan sidebar order. Home is rendered first, outside any group. */
export const FAN_GROUPS: FanGroup[] = [
  { id: 'drivers', heading: 'Drivers', pillars: ['drivers'] },
  { id: 'teams', heading: 'Teams & Cars', pillars: ['constructors', 'ghost-car'] },
  { id: 'race', heading: 'Race & Strategy', pillars: ['tyre-strategy', 'race-craft', 'aero'] },
  { id: 'hood', heading: 'Under the hood', quiet: true, pillars: ['lap-decomposition', 'ml', 'query', 'data-quality', 'how-it-works', 'roadmap'] },
]

export interface FanPillarCopy {
  /** Short sidebar / breadcrumb label. */
  label: string
  /** Section landing title. */
  title: string
  hook: string
}

export const fanPillars: Record<string, FanPillarCopy> = {
  home: { label: 'Home', title: 'Off The Pace', hook: 'F1 data, with the receipts. See who was quick, when the tyres gave up and where the time went. Model numbers are estimates, not verdicts.' },
  drivers: { label: 'Drivers', title: 'Who drives it best?', hook: 'Ratings, consistency, wet-weather form and favourite circuits. Estimates from the lap data, not verdicts.' },
  constructors: { label: 'Teams', title: 'Which team built the best car?', hook: 'An estimate of what each car does with the driver set aside, track by track.' },
  'ghost-car': { label: 'Equal Cars', title: 'What if the cars were equal?', hook: 'Re-rank the drivers with the car advantage modelled out. An estimate, not a verdict.' },
  'tyre-strategy': { label: 'Tyres & Pit Stops', title: 'When do the tyres give up?', hook: 'Tyre life, pit stops and what happens after the cliff.' },
  'race-craft': { label: 'Safety Cars & Flags', title: 'What happened out there?', hook: 'Safety cars, virtual safety cars and red flags, lap by lap.' },
  aero: { label: 'Dirty air & track', title: 'How much does following another car hurt?', hook: "Dirty air, a track that gets faster, and how the field's pace shifts lap by lap." },
  'lap-decomposition': { label: 'Where the time goes', title: 'Where does a lap time go?', hook: 'Split a lap into fuel, tyres, traffic and the rest. The split comes from a model, so treat it as an estimate.' },
  ml: { label: 'Predictions', title: 'Can a model call the tyre cliff?', hook: 'Model fit figures, and a simulator you can try. Estimates, not verdicts.' },
  query: { label: 'Query Lab', title: 'Want to ask the data directly?', hook: 'For people who write SQL: ask the data yourself, right in your browser.' },
  'data-quality': { label: 'Can I trust the data?', title: 'Can I trust the data?', hook: 'How many laps are usable, race by race and season by season.' },
  'how-it-works': { label: 'How it works', title: 'How does this all work?', hook: 'How the timing data reaches the AI assistant, with one example answer and its sources.' },
  roadmap: { label: 'Coming soon', title: 'What is coming next?', hook: 'Features planned but not live yet, and the data each one is waiting on.' },
}

export interface FanRouteCopy {
  title: string
  hook: string
}

export const fanRoutes: Record<string, FanRouteCopy> = {
  '/': { title: 'Off The Pace', hook: fanPillars.home.hook },

  '/ghost-car': { title: fanPillars['ghost-car'].title, hook: fanPillars['ghost-car'].hook },
  '/ghost-car/standings': { title: 'What if the cars were equal?', hook: 'Every driver re-ranked with the car advantage modelled out. An estimate, not a verdict.' },
  '/ghost-car/championship': { title: "Who would score most in one team's car?", hook: "Every driver tried in the same team's car, one at a time. A what-if estimate, not a result." },
  '/ghost-car/hidden': { title: 'Who drove better than the results show?', hook: 'Drives that earned less than the model expected. A pointer to rewatch, not a ruling.' },

  '/lap-decomposition': { title: fanPillars['lap-decomposition'].title, hook: fanPillars['lap-decomposition'].hook },
  '/lap-decomposition/waterfall': { title: 'What makes up a lap time?', hook: "Fuel, tyres, car, dirty air and driving: a model's split of a lap into parts. An estimate." },
  '/lap-decomposition/race-lost': { title: 'How was the race lost?', hook: "Where a driver's race time went against the rest of the field: fuel, tyres, car, traffic and driving. An estimate of the split." },
  '/lap-decomposition/sectors': { title: 'Which part of the lap costs the time?', hook: "The lap's three timing sectors: where each driver gains and loses against the field's typical time." },

  '/tyre-strategy': { title: fanPillars['tyre-strategy'].title, hook: fanPillars['tyre-strategy'].hook },
  '/tyre-strategy/survival': { title: 'When do the tyres die?', hook: 'Which stints ran long enough to reach the cliff, one race and tyre at a time. An estimate.' },
  '/tyre-strategy/degradation': { title: 'When does pace drop off?', hook: 'How much pace the tyre model expects each extra lap on a set of tyres to cost. An estimate.' },
  '/tyre-strategy/pit-gantt': { title: "The Pit Wall's Playbook", hook: 'Every set of tyres, lap by lap, with an estimate of how well each stop was timed.' },
  '/tyre-strategy/recovery': { title: 'Does the pace come back?', hook: 'After a tyre starts to fade, how often did the pace pick back up? Odds from past stints.' },
  '/tyre-strategy/party-mode': { title: 'Who turns it up for qualifying?', hook: "Each team's one-lap pace set against its race pace. A model estimate." },

  '/aero': { title: fanPillars.aero.title, hook: fanPillars.aero.hook },
  '/aero/dirty-air': { title: 'What does following another car cost?', hook: 'Roughly how much time each driver lost running close behind another car. A model estimate.' },
  '/aero/lap-map': { title: 'Clean Air vs. Dirty Air', hook: 'Mapped lap by lap: where you breathe free and where the turbulence bites.' },
  '/aero/track-evolution': { title: 'Does the track get faster?', hook: 'How lap times shift through a race, often as rubber goes down on the track. A model estimate.' },
  '/aero/field-pace': { title: 'How fast was the field, lap by lap?', hook: "The field's typical pace through a race, adjusted for fuel and tyres. A model estimate." },

  '/race-craft': { title: fanPillars['race-craft'].title, hook: fanPillars['race-craft'].hook },
  '/race-craft/race-control': { title: 'When did the safety car come out?', hook: 'Safety cars, virtual safety cars and red flags, race by race, on the lap they happened.' },

  '/drivers': { title: fanPillars.drivers.title, hook: fanPillars.drivers.hook },
  '/drivers/ratings-timeline': { title: 'Who peaked when?', hook: "How each driver's rating rose and fell across the eras. Estimates, not a ranking of greatness." },
  '/drivers/consistency': { title: 'Who is the most consistent?', hook: 'Who delivers the same lap again and again, and who is all peaks and valleys?' },
  '/drivers/quali-vs-race': { title: 'Saturday star or Sunday star?', hook: 'One-lap qualifying pace against race pace, driver by driver.' },
  '/drivers/circuit-affinity': { title: 'Which tracks suit each driver?', hook: 'The tracks where a driver tends to do better than their own usual level. An estimate.' },
  '/drivers/era-translator': { title: 'How do different eras compare?', hook: "Every season rated the same way: the gap to a driver's own teammate in the same car. An estimate." },
  '/drivers/wet-race': { title: "Who's the Rain King?", hook: 'Who does better than in dry races when rain hits a race? An estimate.' },
  '/drivers/workload': { title: 'Who had the toughest workload?', hook: 'Long stints, time behind other cars and hard use of the tyres, across a season. Estimates from lap data.' },
  '/drivers/synthetic-teammate': { title: 'How do they stack up against a model teammate?', hook: 'A model teammate in the same car, as a yardstick. An estimate, not a verdict.' },
  '/drivers/corner-skill': { title: 'Entry, Apex, Exit', hook: 'Who is strongest on the way into a corner, in the middle and on the way out? An estimate.' },

  '/constructors': { title: fanPillars.constructors.title, hook: fanPillars.constructors.hook },
  '/constructors/structural': { title: 'The Car, Unmasked', hook: 'An estimate of how quick each car was, with the driver and the track set aside.' },
  '/constructors/circuits': { title: 'Which tracks suit each team?', hook: 'Where each team is quicker or slower than its own season form. An estimate.' },
  '/constructors/team-averages': { title: 'How do the teams compare?', hook: 'Season averages for each team, side by side.' },

  '/ml': { title: fanPillars.ml.title, hook: fanPillars.ml.hook },
  '/ml/blind-test': { title: 'Blind Test', hook: 'On hold: no predictions or scores are published.' },
  '/ml/simulator': { title: 'Build Your Own Stint', hook: 'The prediction models running live in your browser. Pick a compound, dial the conditions, and watch the cliff.' },
  '/ml/metrics': { title: 'How good are the predictions?', hook: 'How well the models fit, and where they struggle.' },

  '/query': { title: fanPillars.query.title, hook: fanPillars.query.hook },
  '/data-quality': { title: 'Can I trust the data?', hook: 'How much of the data is usable, by race and season.' },
  '/how-it-works': { title: fanPillars['how-it-works'].title, hook: fanPillars['how-it-works'].hook },
  '/roadmap': { title: fanPillars.roadmap.title, hook: fanPillars.roadmap.hook },
}

export function fanPillar(id: string): FanPillarCopy | undefined {
  return fanPillars[id]
}

export function fanRoute(path: string): FanRouteCopy | undefined {
  return fanRoutes[path]
}
