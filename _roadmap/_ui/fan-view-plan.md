# Fan view: audit, design language and build plan

Owner request: make Fan view friendly, beautiful and easy to read for a large audience (600 to 700 people waiting
to use it), keep Engineer view exactly as it is, and keep a single Fan/Engineer toggle (the one next to search).

Status: plan written 2026-11-28 together with the build. Screenshots: see "Evidence" at the end.

---

## 1. Audit (fan mode, ranked by user impact)

The audit walked every shipped route in `app/src/nav/routes.ts` in Fan mode, at 1440 and 390 wide, in light and
dark, plus the paths that lead to them (home, sidebar, pillar index pages, search palette, breadcrumbs, season and
driver pickers, mobile nav, roadmap, how it works).

| # | Finding | Where | Impact |
|---|---------|-------|--------|
| 1 | **Fan view is Engineer view with a friendlier title.** Below the question-style H1, every page renders the same dense table or chart, the same engineer badge text and the same provenance hashes. No page states its answer. | All 33 feature pages | Very high |
| 2 | **Tables are the main visual on about 20 pages** (RankedTable or a raw `<table>`), with 6 to 8 numeric columns, signed residuals, CIs, `Obs`, `k`, confidence decimals. A fan has to work out who is best. | wet-race, era-translator, synthetic-teammate, workload, corner-skill, ghost standings, championship, hidden (2 tables), structural, team-averages, data-quality, party-mode, recovery, dirty-air-cost, sectors, race-control (pooled table), blind-test, metrics | Very high |
| 3 | **Dead-end landings: pages open on "Select a race" with nothing below.** The first thing a fan sees is an empty box. | dirty-air, lap-map, field-pace, track-evolution, race-lost, sectors, degradation (and waterfall needs two picks) | Very high |
| 4 | **Jargon in Fan copy.** Badge panels and captions say residual, OLS, LOWESS, shrunk, Bayesian prior, Wilson interval, Kaplan-Meier, ONNX, dbt, k, Obs. The footer shows `data:9d634659 · label v16`. | Badges on most pages, race-control captions, home tiles, footer | High |
| 5 | **Sign conventions vary and are unexplained.** Negative = faster on some pages; on wet-race a green "+0.889s" means better; "Pace vs field +1.58s" for the leader on ghost standings (the whole cohort sits above the field mean). A fan cannot tell if bigger is good. | Most ranked pages | High |
| 6 | **Drivers are 3-letter codes only.** VER, ALB, MSC. Fine for engineers; casual fans want names. | All driver pages | High |
| 7 | **Two Fan/Engineer toggles** (top bar and page header), plus per-route overrides that persist. If the page toggle is removed, a stored override could strand a user in a mode they can no longer change. | FeaturePage, viewMode store | High (owner ask) |
| 8 | **Broken or misleading states shown to fans.** Team Averages shows a raw DuckDB Binder Error (local parquet lacks `constructor_pace_is_filled`, so the data and the query are out of step; it fails in Engineer too). Field pace has two tabs both labelled "Why It Matters". RankedTable says "+ 1 more rows (export CSV for full data)". Consistency plots 409 driver-race dots plus a 400-chip legend list for one season. | team-averages, field-pace, RankedTable, consistency | High |
| 9 | **Loading is a grey block for 4 to 10 s** on first load (DuckDB boot). Nothing says what is happening. Ghost-car pages take 9 to 10 s. | DataBoundary | Medium |
| 10 | **Home is engineer-voiced in both modes**: "LIVE ONNX", "dbt models", "Kaplan-Meier", 8 to 10 px tags, truncated titles in the single-viewport desktop layout. | routes/home | Medium |
| 11 | **Mobile**: page header packs the toggle + two buttons; badge tabs wrap; tables scroll sideways; long fan titles in the breadcrumb collide with the parent crumb at 390 px; the floating "Ask the data" button covers content at the bottom right. | FeaturePage, BreadcrumbBar, assistant launcher | Medium |
| 12 | **Controls are mono, uppercase and small** (11 px labels, mono selects). Reads like a terminal. | Every page with a picker | Medium |
| 13 | **Pillar index pages are good** (fan cards with mini visuals); sidebar fan groups are good; search palette already has fan suggestions. Keep them, polish only. | PillarIndex, Sidebar, SearchPalette | Low |

Pre-existing, not caused by this work and not fixed by it (data, not UI): Team Averages query error on the local data
build. It needs a data republish or a query change by the data owner.

---

## 2. Design language (Fan view only)

One rule above all: **lead with the answer, then the picture, then the detail.**

### 2.1 Page anatomy

```
Kicker (pillar name, accent, mono 11px)                    [Ask about this] [Share]
H1: the question (30 to 36px, bold)
Hook: one sentence (16px, muted)
(i) What am I looking at?   <- closed disclosure holding the old badge text, reworded where it is jargon
Controls (race / season / driver), big, sans
┌ Takeaway card ──────────────────────────────────────────────┐
│ THE SHORT ANSWER  [Estimate]                                │
│ Alex Albon gains the most in the wet: about 0.45s a race.   │
│ One supporting line with the most important caveat.         │
│ [stat] [stat] [stat]                                        │
└─────────────────────────────────────────────────────────────┘
┌ Visual section: ranked bars / chart, titled with what you learn ┐
└─────────────────────────────────────────────────────────────────┘
(i) More detail / About these numbers  <- caveats, thin-sample notes, method
Footer: How we worked this out ->   (i) Data details (provenance)   Download data
```

### 2.2 Type scale (Fan)
- Kicker: 11px mono uppercase, tracking-widest, accent red.
- H1: `text-3xl sm:text-4xl font-bold tracking-tight`.
- Takeaway headline: `text-xl sm:text-2xl font-semibold leading-snug`.
- Section title: `text-base font-semibold`. Section subtitle: 13px muted.
- Body: 15px, `leading-relaxed`. Minimum text on a Fan page: 12px (never 8 to 10px).
- Numbers: sans, `tabular-nums font-semibold`. Mono only for codes and the kicker.

### 2.3 Spacing and shape
- 4px grid. Card padding `p-4 sm:p-6`; gap between blocks `gap-6`.
- Cards: `rounded-2xl border border-border bg-surface`. Inner tiles `rounded-xl`.
- Max width 5xl (simulator keeps `wide`).

### 2.4 Colour semantics
- Green (`emerald`, text 700 light / 400 dark) = better. Rose = worse. Amber = caution / small sample.
  Sky = "Estimate" pill. Gold (`--color-favourite`) = your driver. Accent red = brand and interactive only, never "bad".
- Team colours (`constructorColor`) for team bars and driver bars where a team is known.
- Colour is never the only signal: values carry words ("0.32s faster"), pills carry text.
- Text tones are picked for WCAG AA on both themes (`ui/fan/tone.ts`).

### 2.5 Card anatomy
- **Takeaway** (`ui/fan/Takeaway`): eyebrow, one-sentence headline computed from the data, optional detail line,
  `estimate` pill, `thin` pill, up to four stat tiles.
- **StatTiles**: label (12px), value (24px bold tabular), hint (12px, says what the number means).
- **RankedBars**: rank, name (+ sublabel: team, races), bar (zero-based or diverging around a centre line), value
  in words. Top 10 then "Show all N". Your driver always visible, gold edge and star. Low-confidence rows faded with
  the reason in words ("only 4 wet races").
- **FanSection**: titled card. The title says what you learn ("Who loses least in the wet"), the subtitle says how
  to read it ("Bar to the right = better in the wet than in the dry").
- **InfoDisclosure**: closed `<details>` with an (i). Caveats live here, never deleted.
- **ChoiceChips**: 2 to 6 options as big pills (40px tall). Long lists stay native `<select>`.

### 2.6 Chart rules
- One idea per visual. Prefer ranked bars over tables, a single annotated line over many, small multiples over legends.
- Axis labels in words ("seconds slower than the field per lap"), not column names.
- Direction is always labelled: diverging bars carry end labels ("← faster", "slower →").
- Existing shared charts (LineWithCIRibbon, SurvivalCurve, Gantt, Heatmap, Waterfall, Scatter, QuantileFanChart)
  may be reused in Fan view as they are. Do not change their code: they serve Engineer view. Wrap them in a
  FanSection with a plain subtitle, and add the takeaway above.
- Heatmaps with more than ~15 rows or columns are replaced in Fan view by a "pick one, see its top 5" view.

### 2.7 How a number is explained in plain English
- Say who, what, how much, and against what: "Norris was 0.21s a lap faster than the field average".
- Use `fasterSlower`, `fmtPct`, `plural`, `ordinal`, `joinNames`, `teamName` from `ui/fan/format`.
- Round to what matters: lap time gaps to 2 dp (0.01s), shares to whole percents, counts with separators.
- Model outputs say "estimated", "about", "the model puts"; never "proves", "pure skill", "really fastest".
- "Model decomposition" / "estimate" limits never become verdicts: "the model's split", "an estimate of".

### 2.8 Takeaway rules (data honesty)
- Built from queried data with `pickLeader` / `rankBy` / `shareOf` (`ui/fan/takeaway`), never hard-coded.
- Handle every outcome: `empty` (say there is nothing to rank and what to try), `thin` (say the sample is too small
  to name a leader and show the best guess as a guess), `single`, `tie` (name everyone tied), `clear`
  (name the leader and the margin to second).
- Use an `eligible` filter for small samples (the same thresholds the page already uses for fading or confidence).
- When the margin is inside the page's own uncertainty, say "too close to call".
- Each page's sentence builder is a pure function in the feature folder (`fanTakeaway.ts`) with unit tests for every
  outcome kind.

### 2.9 Loading, empty, error
- Loading (`FanLoading`): skeleton in the shape of the page (answer card + bars) and a line "Crunching the laps in
  your browser. The first page can take a few seconds."
- Empty (`FanEmpty`): a plain title and what to try ("Try another race. Some races have too few clean laps.").
- Error (`FanError`): "This view could not load its data", a Reload button, the technical message in a closed
  disclosure. No raw SQL errors in the face of a fan.
- Race pickers: in Fan view, when no race is chosen, use the latest race of the season (`fanDefaultRace`). The URL is
  not written, so Engineer behaviour and deep links are unchanged.

### 2.10 Motion
- Takeaway cards slide up 8px and fade (200 to 300 ms). Bars grow to width (500 ms ease-out).
- Everything honours `prefers-reduced-motion` (`motion-reduce:` variants; framer-motion `useReducedMotion`).

### 2.11 Mobile (390px)
- Single column. Bars keep rank, name and value on one row; the name column is up to 9rem and truncates.
- Tap targets at least 40px (chips, selects, disclosure summaries 44px).
- No horizontal scroll on Fan pages. Tables are not rendered in Fan view.

### 2.12 Accessibility
- Ranked bars are an `<ol>` with an `aria-label`; bars are `aria-hidden`; the value text carries the meaning.
- Takeaway is a labelled `<section>`; loading is `role=status`; errors are `role=alert`.
- Disclosures are native `<details>`.
- Chips are a radiogroup.
- AA contrast on both themes.

---

## 3. Shared mechanics (built first, WP0)

- `app/src/ui/fan/` primitives: `Takeaway`, `StatTiles`, `RankedBars`, `FanSection`, `InfoDisclosure`,
  `ChoiceChips`, `Pill`, `FanLoading` / `FanEmpty` / `FanError`, `tone`, `format`, `takeaway`, `useIsFan`,
  `useDriverNames`, `fanDefaultRace`. Unit tested.
- **One toggle.** The per-page ModeToggle and "Reset to site default" are removed from FeaturePage (both modes; the one
  allowed Engineer-visible change). The top-bar toggle is the only control.
- **Stranded overrides.** `viewMode` now ignores per-route overrides: the effective mode is always the site mode, and
  any stored `otp:feature-modes` is cleared on first load. A user who had pinned a page to Engineer under a Fan
  site default (or the reverse) now sees the site mode and can change it with the top-bar toggle. `setFeatureMode`
  and `useFeatureOverride` are kept as no-op compatible exports so nothing else breaks.
- **FeaturePage in Fan view**: kicker + bigger H1, badges move into an "(i) What am I looking at?" disclosure,
  footer becomes "How we worked this out", "(i) Data details" (provenance) and "Download data". DataBoundary gets a
  `fan` flag for the Fan loading, empty and error states. Engineer markup is untouched apart from the toggle row.
- **Fan control styling**: FeaturePage puts `data-view="fan"` on its root in Fan view only; `styles.css` styles
  native selects and the old uppercase labels inside it (sans, 14px, 40px tall, rounded). Engineer has no attribute.

## 4. Page-by-page spec (Fan view)

Each page renders `{fan ? <FanX/> : <existing engineer JSX, unchanged>}`. The Fan component lives in a new
`FanView.tsx` in the feature folder; sentence logic in `fanTakeaway.ts` + `fanTakeaway.test.ts`.

**Drivers**
- *Wet-race (Rain King)*: Takeaway "X gains the most in the wet: about Ns a race over their dry form", eligible =
  `sample_weight >= 0.5`. Stats: specialists count, drivers compared, wet races in the data. Diverging RankedBars of
  `wet_advantage_s` (ends "worse in the wet" / "better in the wet"), sublabel "N wet races", faded under 0.5.
  Disclosure: shrinkage caveat in words.
- *Era translator*: takeaway naming the driver whose rank moves most between eras; bars of translated rating;
  rank change shown as "▲3" chip.
- *Synthetic teammate*: "X beat the model teammate by the most"; diverging bars of gap to model teammate; caveat that
  the teammate is a model.
- *Workload*: "X had the heaviest workload in <season>"; zero-based bars of the workload index; stat tiles for the
  three components where present.
- *Corner skill*: per driver strongest phase (entry / apex / exit). Takeaway names the best at each phase; three small
  ranked lists (top 5) side by side, stacked on mobile.
- *Consistency*: aggregate per driver for the season (lap-weighted mean of per-race spread), takeaway "X was the
  most consistent: lap times spread about Ns". Ranked bars (lower spread = better). Scatter stays Engineer-only.
- *Quali vs race*: "X gains the most on Sunday; Y is the Saturday specialist". Diverging bars of race minus quali
  skill (ends "better on Saturday" / "better on Sunday").
- *Circuit affinity*: pick a driver (defaults to your driver, else the top driver) and show their top 5 and
  bottom 5 tracks as bars. Takeaway "X's best track is Y". Heatmap stays Engineer-only.
- *Ratings timeline*: keep the chart (few lines, already visual) under a takeaway "Who peaked highest" computed
  from series peaks; limit default lines to top 5 + your driver.

**Teams and equal cars**
- *Ghost standings (equal cars)*: podium of the top 3 (names, team colour) + RankedBars of gap to leader (not
  "pace vs field", whose sign confuses), sublabel team + races, faded under the confidence floor. Takeaway handles
  tie and thin. "An estimate, not a verdict" pill.
- *Championship*: takeaway "In equal cars the model has X as champion; the real champion was Y" (only when both are
  in the data). Bars of counterfactual points; a "moved ▲/▼ N places" chip from real position.
- *Hidden performance*: "X's drive at Y earned the most less than expected"; top 10 drives as cards (driver, race,
  expected vs actual in words). Season table becomes bars of total hidden points.
- *Structural pace (The car, unmasked)*: ChoiceChips race / qualifying; RankedBars of gap to the fastest car, team
  colours; takeaway "X had the fastest car in <race/season>, about Ns a lap clear". "Too close to call" when the CI
  overlaps.
- *Circuit interaction*: pick a team (chips of teams) and show its best and worst 5 circuits as bars; takeaway names
  the team's strongest track.
- *Team averages*: bars of the car term per team; takeaway. (Currently errors on the local data: show FanError.)

**Race and strategy**
- *Tyre survival*: keep the survival curve, add a takeaway "Half of <compound> stints reach the cliff by lap N" read
  from the curve (median), stat tiles per compound.
- *Degradation timeline*: default race; takeaway "Pace dropped about Ns over a stint"; keep the line chart.
- *Pit Gantt*: keep the Gantt (it is visual), takeaway "Most drivers ran N stops; the winner ran …" from the data.
- *Recovery forecast*: bars of recovery chance per compound (zero-based, %); takeaway "Hards are the most likely to
  come back (N%)".
- *Party mode*: keep the playful view, replace its table with bars.
- *Race control*: takeaway "This race had N safety cars and N VSCs; N of M laps under caution". Keep the lap strip.
  Pooled stats become stat tiles ("Safety car in 57% of races since 2018") with the interval in the disclosure.
  The per-season table becomes zero-based bars.

**Dirty air and track**
- *Dirty air cost*: default race; bars of total time lost in dirty air per driver; takeaway "X lost the most behind
  other cars: about Ns over the race". Estimate pill.
- *Lap map*: default race; takeaway "X spent the most laps in dirty air (N of M)"; heatmap stays, with a plain legend.
- *Track evolution*: default race; takeaway "The track got about Ns faster over the weekend"; keep the line.
- *Field pace*: default race; takeaway on the drop from first to last green lap; keep the line.

**Where the time goes**
- *Waterfall*: default race and driver (winner or your driver); keep the waterfall, add a sentence for the biggest
  term in plain words. Estimate pill ("model split").
- *Race lost*: default race and driver (P2 or your driver); takeaway "Most of the gap to the winner came from X".
- *Sectors*: default race; bars per driver of time lost per sector; takeaway names the sector that cost most.

**Predictions and data**
- *Blind test*: stat tiles (hit rate, typical error in laps) + takeaway "On races it never saw, the model called
  the cliff within N laps in M% of stints". Scatter kept; tables to Engineer.
- *Simulator*: already interactive. Larger controls, a plain readout "Cliff expected around lap N (estimate)".
- *Metrics*: three stat tiles (one per model) with "beats the simple baseline by N%"; charts stay.
- *Data quality*: takeaway "N% of laps are usable this season"; bars of usable share per race (lowest first).

**Paths in**
- *Home*: Fan copy for tags and hooks (no ONNX, dbt, Kaplan-Meier), a "Start here" row of four questions, readable
  type (min 12px) in the desktop layout.
- *Pillar index*: keep; minor polish (min 13px hooks).
- *Roadmap, How it works, Query Lab*: keep; Query Lab is an engineer tool, so in Fan view add a one-line "This is
  for SQL users" note.

## 5. Work packages

All agents: model Sonnet. File ownership is exclusive. Shared files are read-only for page agents.

| WP | Owner | Files (exclusive) | Order |
|----|-------|-------------------|-------|
| WP0 | lead | `src/ui/fan/**`, `src/ui/layout/FeaturePage.tsx`, `src/ui/feedback/DataBoundary.tsx`, `src/state/viewMode.ts`, `src/state/viewMode.test.tsx`, `src/styles.css` | first |
| WP1 | sonnet | `src/features/{wet-race-specialist,era-translator,synthetic-teammate,driver-workload,corner-phase-skill}/` (page.tsx + new FanView/fanTakeaway files) | after WP0 |
| WP2 | sonnet | `src/features/{driver-consistency,quali-vs-race-skill,driver-circuit-affinity,era-ratings-timeline}/` | after WP0 |
| WP3 | sonnet | `src/features/{ghost-race-standings,counterfactual-championship,hidden-performance,constructor-structural-pace,constructor-circuit-interaction,constructor-team-averages}/` | after WP0 |
| WP4 | sonnet | `src/features/{tyre-cliff-survival,stint-degradation-timeline,pit-strategy,tyre-recovery-forecast,party-mode,race-control}/` | after WP0 |
| WP5 | sonnet | `src/features/{dirty-air-cost,dirty-air-lap-map,track-evolution,field-pace-curve,lap-waterfall,race-lost,sector-decomposition}/` | after WP0 |
| WP6 | sonnet | `src/features/{blind-test-scoreboard,degradation-simulator,model-metrics,data-quality-audit}/`, `src/routes/query.tsx` | after WP0 |
| WP7 | sonnet | `src/routes/home/**`, `src/routes/PillarIndex.tsx`, `src/routes/roadmap.tsx`, `src/routes/how-it-works/**` | after WP0 |
| WP8 | lead | verification, screenshots, engineer comparison | last |

Never edited by anyone here: `src/assistant/**`, `src/features/*/card.ts`, `src/features/*/cards.ts`,
`src/ui/charts/**` (shared with Engineer), `app/public/data`, `data/*.duckdb`, `app/.env.local`.

### Acceptance (every page)
1. Engineer view pixel-identical to the baseline, except that the page-header toggle row no longer has the toggle.
2. Fan view: a takeaway card computed from data, with tests covering empty, thin, tie and clear outcomes.
3. No `<table>` and no RankedTable in Fan view.
4. No jargon in visible Fan text (residual, OLS, LOWESS, shrunk, posterior, prior, CI, k, Obs, ONNX, dbt). Caveats
   kept in plain words, inside a disclosure if long.
5. No dead-end landing: race pickers default to the latest race in Fan view.
6. 390px: no horizontal scroll, tap targets ≥ 40px.
7. `pnpm typecheck`, `pnpm lint`, `pnpm vitest run` pass for touched files.

## 6. Needs an owner decision / other sessions
- **Assistant launcher** (`src/assistant/**`, not ours): the floating "Ask the data" button covers the bottom right
  of content on desktop and mobile (it sits over table values and the footer). Suggest: add bottom padding to `main`
  equal to the launcher height on mobile, or make the launcher a compact icon below `sm`. The "Ask about this" button
  in the FeaturePage header already provides the same entry point.
- **Team Averages data**: the local parquet lacks `constructor_pace_is_filled`, so the query fails in both modes.
- **Driver names** come from the published `assistant_entities` table (the same source as the "Your driver" picker).
  If that table is ever dropped from the publish, Fan view falls back to codes.

### Added after the build (owner decisions / other owners)
- **Bundle budget**: the tree was already over `perf-budget.json` before this work (102% raw / 103% gzip). Fan view adds about
  238 KB raw (~75 KB gzip), almost all in lazy per-route chunks (+14 KB on the entry chunk). Decide: accept and run
  `make app-bundle-budget-update`, or ask for a trim pass.
- **Engineer pit page crash** on races with an unrecorded tyre compound (`compoundColor(null)` in the shared Gantt path;
  197 stints over 20 races, e.g. 2021_12, 2025_6, 2025_13). Pre-existing; Fan view works around it.
- **Recovery forecast copy is stale**: methodology/docs say ~58-64% recovery, published data gives 41-53%. Also the
  query counts "no later lap" as "no recovery"; excluding those changes the order. Owner decision.
- **Shared Gantt** (ui/charts, Engineer-owned): early stops not in the legend; white/dashed marks invisible on light theme;
  legend wording "Verdict / decision quality".
- **Hidden performance** Fan copy mixes "model place vs real finish" with a team-adjusted shortfall, and retirements
  appear to count as low finishes. Worth a simpler headline in a follow-up.
- **Simulator**: the second prediction model (laps-left) reported "not available" in the dev run; check it in a prod build.
- `tyre-cliff-survival/fanCompounds.ts` is imported across features: move into `ui/fan`.

## Evidence
Screenshot folders (absolute paths) are listed in the final report of the build session.

## Progress checklist (resume from here if cut off)

Updated 2026-11-29. "Wired" = FanView.tsx exists and page.tsx branches on `useIsFan()`.

- [x] Audit + baseline screenshots (engineer + fan, 1440/390, light/dark): `scratchpad/fan-ui/before/`
- [x] WP0 shared: `ui/fan/**`, FeaturePage (single toggle, Fan header/footer/notes), DataBoundary Fan states, viewMode (overrides retired and cleared), styles.css fan selects
- [x] Reference page: wet-race-specialist
- [x] WP1 wired: era-translator, synthetic-teammate, driver-workload, corner-phase-skill, driver-consistency
- [x] WP2 wired: quali-vs-race-skill, driver-circuit-affinity, era-ratings-timeline, constructor-circuit-interaction
- [x] WP3 wired: ghost-race-standings, counterfactual-championship, hidden-performance, constructor-structural-pace, constructor-team-averages (test typing fixed by lead)
- [x] WP4 wired: tyre-cliff-survival, stint-degradation-timeline
- [x] WP4b: pit-strategy, tyre-recovery-forecast, party-mode (respawned, done)
- [x] WP5 wired: dirty-air-cost, dirty-air-lap-map, track-evolution, field-pace-curve, race-control
- [x] WP6 wired: lap-waterfall, race-lost, sector-decomposition, data-quality-audit
- [x] WP7 wired: blind-test-scoreboard, model-metrics, degradation-simulator
- [x] WP8 nav surfaces: FanHome, PillarIndex, roadmap, how-it-works, query intro, fanCopy
- [x] Lead review of fan screenshots (`scratchpad/fan-ui/after/`); fixes: StatTiles values wrap, consistency pace tile wording, fan breadcrumb parent crumbs no longer shrink, pit/recovery fan hooks softened
- [x] e2e specs that assert Engineer internals pinned to Engineer view (`useEngineerView` in e2e/_helpers.ts); `expectNoQueryError` also catches the Fan error state
- [x] Final verification (2026-11-29): typecheck ok; lint 0 errors (pre-existing warnings only); vitest all pass except 3 pre-existing assistant honesty citation tests (schema.yml lines moved, not ours); build ok; bundlesize over budget (pre-existing, see owner decisions); e2e 11 pass / 4 skipped on a build without .env.local (onnx-inference fails on the build that reads app/.env.local, in both modes; the same source built without it passes, so it is build configuration, not Fan code; the pre-revamp source with .env.local was not tested); engineer view: 176/176 screenshots identical to the pre-revamp source except the removed toggle
