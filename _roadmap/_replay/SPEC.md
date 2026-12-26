# Race replay: spec

A companion for rewatching any 2018-2025 race. Pick a race, pick a driver, and relive it from their seat, in step with
the video you are watching on F1TV. Contract: `app/src/features/replay/core/types.ts` (read it first, in full).

## Who it is for
A fan with the race archive on the TV and this on a laptop or tablet. Within 10 seconds of landing they must be inside a
race. They may not know the result: **never reveal it before they reach it**. Second user: the owner, who rewatches races
and pins facts to the second.

## Flow
1. `/races`: every race, by season. Track outline, name, date, spoiler-free tags (wet, safety cars). Search. One click in.
2. `/races/:raceId`: the race lobby. "Whose race do you want to live?" Driver grid in grid order, plus journeys. Results hidden
   behind a deliberate reveal.
3. `/races/:raceId/watch?driver=HAM&view=onboard&t=1234&journey=<id>`: full-screen replay, outside the normal app shell.
4. Studio: `?studio=1` on the watch page, dev server only. Adds and edits notes and journeys, saved to
   `app/src/features/replay/content/<raceId>.json`.

Pages load static files from `${DATA_CDN_BASE}/data/replay/`. They do not need DuckDB, so they mount outside `DataLayout`.

## Watch page: what is on screen
The chosen driver is the subject of everything. Changing driver keeps the time.
- **Stage**: 3D onboard / chase / heli, or the 2D track map. The view not on stage is a small inset; click it to swap.
- **Timing tower**: order, gap, tyre and age. Click a row to jump into that car. Your driver is always visible.
- **Driver HUD**: speed, gear, throttle, brake (on/off), RPM, DRS, position, gap ahead and behind, tyre.
- **Story card**: the current moment or note. Never covers the car.
- **Timeline**: whole race, laps marked, safety car / red flag bands, moments as ticks, your driver's stops. Scrub anywhere.
  Moments ahead of the playhead show as unlabelled ticks (spoilers).
- **Transport**: play, -10s, +10s, previous / next lap, previous / next moment, 1x 2x 5x 10x 30x, sync.
- **Sync to video**: "Press when the lights go out on your screen", then +-0.5 s nudges. Holds the offset, plays at 1x.
- Keys: space, left/right 5 s, shift+left/right lap, up/down driver, 1-4 views, N next moment, F fullscreen, ? help.

## Look
The reference is the owner's deck: `/Users/justin/Library/Mobile Documents/com~apple~CloudDocs/Documents/study /BITS/semester 2/data viz/twenty-seconds`
(look at `exports/slides/Slide 17 replay.png`, `Slide 08 race-so-far.png`; read `src/styles/tokens.css`, `src/styles/deck.css`,
`src/slides/replay.tsx`, `src/world/`). READ ONLY: never write there.
- Near-black stage, one accent: the chosen driver's team colour (`--drv`). Everything not about them is grey.
- Saira Condensed italic heavy for the lap number and claims; Saira for sentences; IBM Plex Mono for numbers, tabular.
- Fixed meanings: green gain, red loss or red flag, amber caution or decision, purple fastest or model, tyre colours for tyres only.
- Motion explains: cars glide, tower rows slide, numbers never jitter in width. Honour `prefers-reduced-motion`.
- Always dark, whatever the app theme. CSS lives in replay-scoped files, every class prefixed `rp-`.
- Works at 1440x900, 1024x768 (tablet) and 390x844. Tap targets >= 40 px. Text >= 12 px. AA contrast.
- Plain British English, short sentences. No jargon without a gloss. Never mention what we are building or data plumbing.
- No F1 logos, team logos, driver photos, broadcast footage or audio. Names, numbers and colours are fine.

## Honesty
- Position is sampled about every 0.3 s and car data every 0.24 s; between samples we interpolate. Brake is on/off. The onboard view is
  a reconstruction: label it "Reconstructed from telemetry", never "footage" or "live".
- Data text states only what the data shows. "Gained two places", not "a brilliant move". A position change during a pit stop is not a pass.
- Never write race history from memory, in code, notes, fixtures or journeys. Only the owner writes facts.
- Missing data reads "no data", never 0.

## Rules for every agent
- Edit only the files you own. Need a change elsewhere? Say so in your report. `core/types.ts` belongs to the lead.
- Several agents share this working tree. Never run git add, commit, push, stash, checkout, reset or restore. Never install packages.
- `data/bronze/` is read only. Never touch `data/*.duckdb`, `app/.env.local`, or existing files in `app/public/data` (write only `app/public/data/replay/`).
  Never read or print the root `.env`.
- Run your own dev server on your own port and stop only that one. Use your own scratch folder.
- Python: `.venv/bin/python` from the repo root. Cap heavy work at 4 processes: the machine is shared.
- Checks finish in about a minute where possible; run independent ones in parallel. Do not skip any.
- **Visual verification is the definition of done.** Take Playwright screenshots of the real page with real data, open every PNG with Read,
  list what is wrong as a harsh design critic would, fix it, repeat until nothing is left. Moving things need at least 4 frames over time.
- Report in under 400 words: what works, what you checked and how, screenshot paths, what is weak or not done. Do not oversell.

## Second round: Duel (not in the first build)
Owner reference: objectivef1.com/compare. Take the ideas, not the look or code (it is another product's work).
From the replay, press "Duel" to put your driver against a rival on the same lap, or against their own earlier lap.
- Both cars leave the line together, in 3D or on the map, matched by time. The readout compares them at the same point of the track.
- The road is painted by who is gaining there; stronger colour, bigger gain.
- "Where it was won": the three corners with the largest gains, each with one sentence and a Watch button that plays just that corner,
  slowed to 0.25x or 0.5x.
- Speed and time-gap traces against distance, sharing one cursor with the car.
- Team-mates share a team colour, so the rival takes a second, clearly different colour.
- Differences smaller than the sampling can support (car data every 0.24 s) are shown as "too close to call".
- Sync is off in a duel; leaving returns to the same second of the race.
