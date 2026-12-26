# Race replay: handoff, 26 December 2026

Read this, then [SPEC.md](SPEC.md), then `app/src/features/replay/core/types.ts`. No agents are running. Nothing is committed, pushed or published.

## The goal, in the owner's words
"Have users pick a race and keep getting right into it with curated journeys they can take per race. I will personally rewatch races and
add facts ... so that when users watch race archives they have their very own F1TV telemetry style replay." The user "must be able to view
what happened from the POV of the driver they choose". Look reference: the owner's twenty-seconds deck (path in SPEC.md). They also shared
objectivef1.com/compare, which became Duel.

Owner instructions for this work: use Opus 5.6 agents with strong prompts, several at once; always verify visually before moving on;
scout GitHub for reusable work with Sonnet (done). They ruled out CI work as the task. The owner makes all commits.

## See it
`cd app && pnpm dev`, then `/races`. Straight in: `/races/2019_12/watch?driver=HAM&studio=1`. `app/.env.local` already points at local data.

## What exists and works
| Part | Where | State |
|---|---|---|
| Exporter | `scripts/export_replay.py`, `scripts/replay/`, tests in `scripts/tests/test_export_replay.py` | 170 races in `app/public/data/replay/` (git-ignored, 1.3 GB). `--race`, `--season`, `--all --jobs 4` (about 80 s for all), `--check`, `--force` |
| Race picker, lobby | `app/src/features/replay/browse/` | Done. Spoiler-free, starting grid, journeys, hidden result |
| Engine, player | `core/`, `watch/` | Done. Map, tower, HUD, timeline, journeys, Match video, phone layout. 60 fps at 30x on this Mac |
| 3D view | `onboard/`, assets and licences in `app/public/replay/` | Done. Onboard, chase, heli |
| Studio | `studio/`, `app/scripts/replay-studio-plugin.ts` | Done, dev server only. B pins, W writes up. Saves to `app/src/features/replay/content/<raceId>.json` |
| Duel | `duel/` | Done on the 2D map. Press D |

Also changed: `App.tsx` (routes; the watch page is outside the app shell), `vite.config.ts`, `nav/routes.ts` (label), three `ui/layout` files
(hide the export-date banner, season picker and driver picker on `/races`), `app/.gitignore`, `package.json` (three, three @fontsource
packages, @types/three). Screens that set the standard: [shots/](shots/).

Last checks, 26 December, after the final round: typecheck clean; eslint 0 errors; 2,433 vitest tests pass; 31 exporter tests pass; all 170 races
pass `--check` and open in a production build with no errors; Playwright 11 pass, 6 skipped, plus the model page test, which needs the `.onnx` files that
are not on this Mac and passes against the live CDN. The build is inside the size budget (86%).

## The final round is done
**Polish.** One function, `core/start.ts`, words the start of every race. The map opens on a readable grid, with "Follow my driver". Moments start 8 s early.
A fresh visit starts 5 s before the race, with Skip. Studio has draft journeys, live notes and a clearer pin row. Smoke test: `app/e2e/replay.e2e.ts`.

**3D Duel.** Press D, then V. Ghost rival, road painted by who gains, braking bands. `?dview=onboard|chase|heli`. The map is the default.

**Independent test, and what was fixed after it.** Space after a duel reopened it. Duel crashed the page if its code did not load. A lost WebGL context left
a blank stage. The "Two plans" journey was picked from the result, so its title hinted at the winner: it is now picked from the grid. Four shortened races
(2021_12, 2022_7, 2022_17, 2022_18) showed the laps run: they now show the laps planned (`scheduledLaps`). Disqualified cars were said to break down on track.
The instruments were unreadable at 1280 px and the page unusable on a phone held sideways. A failed car download said the data did not exist.

**Bundle.** `dropUnusedDraco` in `vite.config.ts` leaves out three's own decoder files. If three renames them, the build warns.

## Known limits
- Missing races: 2018_2 (no car data), 2018_14 (no laps), 2020_1 (positions and lap times disagree). 2026 is not included.
- Running order matches official lap ends at 97.4% or better; 26 races are below 99%. 2020_9 is doubtful around lap 8.
- 2018 and 2019 positions: 5 to 13 m out in the middle of the range on green laps, 15 to 47 m at worst (95th percentile); behind a safety car 120 to
  350 m or more. Measured against raw positions in 7 races. 2022_18: 26 of Bottas's laps are estimated.
- 2020_11 shows no cars for 3.5 s. One car sticks for 6 to 11 s leaving the pits after a red flag in 2021_2 (STR), 2020_15 (HAM), 2023_19 (HAM).
- The 3D car is one modern shape for every season; scenery and side-by-side spacing are drawn, not data.
- 2020_9 lists only the lap 7 stops: 13 stops in the source are missing. 2021_12 misses 2. Not looked into.
- A shortened race can still be guessed from its time in the picker and from the timeline.
- Entering or leaving 3D rebuilds the scene and freezes the page for about 0.3 s.
- Duel: a rival behind you is only a label onboard; phones have no inset or colour key; the first car home freezes at the line.
- At 1024x768 the journey builder shows about one step at a time.
- Draft note text is hidden on screen but is in the JSON that would ship.
- Never tested: a real F1TV video, a real phone, Safari, a weak GPU, a screen reader.

## Waiting on the owner
- Try Match video with a real F1TV race.
- Publish or not. 1.3 GB on the CDN, and the owner should check F1's terms for the timing data. Until then `/races` stays out of the menu
  (`shipped: false` in `nav/routes.ts`): the live site has no replay data. The publish scripts have not been checked for this folder.
- The release checklist still lists "Change the exposed F1 password".

## Practical notes
- Playwright's default browser is not installed. Use `executablePath`
  `~/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell` with `--use-angle=metal`.
- Existing before this work and not part of it: the deleted files under `data/_archive-2026-11-14/` and the change to `app/tsconfig.app.tsbuildinfo`.
- Facts about races come only from the owner. Agents never write race history from memory. `content/` is empty today.
