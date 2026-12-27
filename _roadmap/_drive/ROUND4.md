# Round 4: corner practice and targets

**Status, 28 December 2026: built and checked by simulated drivers. No person has driven it. What was built and its limits: [HANDOFF.md](HANDOFF.md).**
Written 27 December 2026, before the code, as a handoff to a new chat; the rest of this file is that plan.
Read [HANDOFF.md](HANDOFF.md) first, for how to run it and how the parts fit. House rules are in [SPEC.md](SPEC.md).

## Why
The owner accepted Monaco for now and asked for the rest of the recommendations, "just to improve user experience massively". The full list, in order:

1. **Corner practice.** Pick a corner, or press "try that again" after a bad one. Start 200 to 300 m before it, against your own best attempt, and restart instantly.
2. **Target ladder.** Bronze, silver and gold times for each track, set for this car, so there is always a goal about a second away.
3. **Track identity.** Under way, one circuit at a time: [TRACKS.md](TRACKS.md). Monaco is accepted; Spa is next, after this round.
4. **Moments from real races.** Needs tyre wear and an opponent first.
5. **Release.** The route is on the dev server only and the data is git-ignored. Needs hosted data, a public route, a challenge link, and a check of the LGPL-3.0 terms of `data/external/tum-racetracks`.

This round is 1 and 2. Neither changes the car or the scenery. Open question, asked but not answered: is the game mainly for the owner or for visitors? If visitors, release comes straight after this round.

Everything below marked *proposal* is the previous chat's design, not something the owner has asked for or seen.

## Part A: corner practice
Paths are inside `app/src/features/drive/`.

### What is already there
- `core/review.ts`, `zonesOf(track)`: the corner list `{ label, from, to, apexFrom, apexTo }`. Corners under 160 m apart are joined, up to three. It can start with a "Run to Turn N" zone whose `apexTo` is 0: leave that one out of practice.
- `coach/` plan: each corner has `brakeFrom, turnIn, apex, fullFrom, speed, gear, brakePeak`. The plan also has a `v` for every step of the lap.
- `game/session.ts`: `place()` puts the car at `L - runUp` using `Reference.lat(s)` and `v(s)`, resets the timer, sets `crossed = 0` and calls `settle()`. `restart(count)`, `recover()`, `act(a)` and `step` (physics, then timer, then events) are the places to extend.
- `core/trace.ts`: `makeTrace, poseAt, timeAt`, enough for a ghost and a live gap. `LapTimer` in `core/lap.ts` records at 20 Hz.
- `game/Run.tsx`: the result panel already says "Most to find: Turn X, 0.18 s", and the pause menu lists time lost per zone. Both are natural ways in.
- `game/__tests__/fakes.ts` (`ring()`, a 1200 m circle with one corner at 600 m) and `setup()` in `session.test.ts`.

### Proposal
- **Start:** about 250 m before `brakeFrom`, already moving at the coach plan's speed, with no 3-2-1. The plan's speed suits this car better than the fastest ghost's, which is what `Reference.v` uses.
- **Timed stretch:** from the start point to about 150 m past `fullFrom`, so a poor exit costs time. Every attempt starts in the same state, so the times compare fairly.
- **End of an attempt:** show the time and the gap to your best attempt in one or two words, then put the car back by itself. Restart (R, touchpad) retries at once.
- **Ghost:** your best attempt at that corner, with the live gap on the HUD.
- **Off the road:** the attempt does not count, by the same rule as a lap.
- **Ways in:** the "Most to find" line on the result panel, each corner in the pause review, a corner chooser on the start screen, and one button while driving.
- **Way out:** "Back to full laps" in the pause menu.

### Watch out for
- Practice must never touch lap records, the history, the ideal lap or "last lap". Give it its own storage key, using the same `roadKey` and `assistsKey` as laps, and make `clearTrack` clear it too.
- A corner near the start line has its start point before the line. `LapTimer` counts crossings and `place()` assumes a run-up to the line, so practice probably needs its own small timer over distance driven. Test a zone that crosses the line.
- "Try that again" needs a **new action**. The D-pad looks free, but `navigate()` in `input/index.ts` sends `up/down/left/right` while driving too, and on a keyboard those come from the steering and pedal keys. Bind the pad button itself (`BTN.DOWN`) and a spare key.
- A new binding also needs a row in `input/bindings.ts` and a position in both pad drawings in `game/Controls.tsx`.
- The coach's sounds are gated by distance driven (`CueGate`). Check they still play after each jump back.
- Keep the frame loop free of allocation.

## Part B: target ladder
### Measured, 27 December 2026, all 36 tracks
Every figure is a share of the **plan time**, the coach plan's own lap: the sum of `plan.step / plan.v[i]`.

| Driver | Share of plan time |
|---|---|
| Simulated driver whose pedals follow only the coach | 1.000 to 1.021 |
| Clean autopilot | 0.921 to 0.955, and 0.972 at `2025_22` |
| Fastest real lap in the file | 0.876 to 1.009 |

So the plan time is a steady yardstick: following the coach well gives a lap within about 2% of it everywhere. The real drivers' laps are not, because their spread between tracks is far wider.
At `2025_17` the autopilot had no clean lap at any of the five speeds tried, so nothing yet shows how much faster than the plan that track can be driven.
Example, Monaco `2025_8` with its new walls: plan 73.8 s, coached driver about 74.4 s, autopilot 68.3 s (at 0.9 effort).

### Proposal
| Target | Share of plan time | 90 s track | Meaning |
|---|---|---|---|
| Bronze | 1.06 | 95.4 s | A tidy lap |
| Silver | 1.01 | 90.9 s | As good as following the coach |
| Gold | 0.98 | 88.2 s | Faster than the coach; within what the autopilot did on the 35 tracks where it had a clean lap |

- These shares are guesses about people: only simulated drivers were measured. Compare them with the owner's own best laps, which are in their browser and not in the repo, before settling them.
- The steps are 3 to 5 s apart, which misses "about a second away". So the **next target** shown is the next medal, or one second under your best when the medal is further off than that.
- Work the times out from the plan when a track loads. The track cards in `game/Picker.tsx` have no plan loaded, so save the medal with the lap record, or write the plan times to a small file.
- Same times whatever aids are on; best laps are already kept apart by aids. Say so on screen if it could confuse.
- Show it on the start screen (`Prep.tsx`, `Progress.tsx`), after a lap (`MomentCard`, `Result`), in the pause menu, and as a medal on the track cards.
- Words: "Target for this car". Never present one as a real driver's time.

## Order of work
1. Practice timer and storage in `core/`, with tests, including a zone across the start line.
2. Practice in `Session`, then the HUD, result, pause menu and start screen.
3. Targets in `core/`, with a test that all 36 tracks give gold < silver < bronze and that the coached driver reaches bronze.
4. Targets on screen.
5. Check in the real game, update `HANDOFF.md` and the "Now" line in `TRACKS.md`, then ask the owner to drive it.

## Checks
From `app/`, side by side where possible:
- `npx tsc --noEmit -p tsconfig.app.json` (`tsc -p .` checks nothing)
- `npx vitest run src/features/drive src/features/replay --maxWorkers=3`. At handoff: 725 passed, 1 skipped.
- `npx eslint src/features/drive src/features/replay`. At handoff: 0 errors, 10 warnings in `game/`.
- Every new menu by pad and by keyboard (`data-nav`, `data-first`, `useMenu`), at 1440 and 1024 wide, and with calm motion.
- Pictures: run `pnpm dev --port 5193 --strictPort`, then Playwright from `app/package.json` with the installed `chrome-headless-shell` and `--use-angle=metal --enable-gpu`. Enter starts the run from the start screen; wait about 5 s for loading.

## Rules that are easy to miss
- The owner commits. Never run git commit, push or stage. All the drive work since `8b17209`, Monaco included, is uncommitted: do not reset or clean the tree.
- Port 5173 is the owner's own dev server. Stop only what you started.
- Use agents only when the owner asks. They asked for the Haiku, Opus, Sonnet split for circuits, not for this round.
- Text for players is plain British English, one or two words while driving, and never mentions work in progress.
- Never touch `data/bronze`, `data/*.duckdb`, `.env*` or other files in `app/public/data`. Install nothing.
