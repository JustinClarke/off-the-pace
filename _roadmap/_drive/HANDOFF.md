# Time trial: handoff, 26 December 2026

Read this, then [SPEC.md](SPEC.md) and [ROUND2.md](ROUND2.md), [ROUND3.md](ROUND3.md), then `app/src/features/drive/core/types.ts`. Nothing is committed.

**Next, from 28 December 2026: the owner drives round 4 (corner practice and targets, below). No person has driven it yet. Plan: [ROUND4.md](ROUND4.md).**
**After that: making each circuit look like the real place. Monaco is accepted, Spa is next: [TRACKS.md](TRACKS.md).**
The owner has now driven all the tracks and is happy with how it looks, so notes below about rounds 2 and 3 not being driven are out of date.

Run: `cd app && pnpm dev`, then `/drive/2023_16?driver=VER`, or `/drive` to pick a track. The route exists on the dev server only.
Data: `.venv/bin/python scripts/export_drive.py --all` writes `app/public/data/drive/` (git-ignored, 48 MB, 36 tracks, 684 ghosts).

## State
| Part | Where |
|---|---|
| Tracks and ghosts | `scripts/export_drive.py`, `scripts/drive/` |
| Car | `physics/`; every tunable is in `physics/spec.ts` |
| Pad, keyboard, rumble, pad tester | `input/`; steering limits in `input/steering.ts` are fitted to the car: refit them after changing grip (`lock.test.ts`) |
| Sound, 3D, page | `audio/`, `view/`, `game/` |
| Road model | `replay/onboard/track.ts`, shared with the replay; behaviour for driven roads applies only when `widths` is passed |

## Round 2, 26 December 2026 (owner: Verstappen is too fast, race my previous time)
- Default chase is your own best lap; also last lap, or a real driver. First visit has no ghost. Choice and history: `core/book.ts`, `core/store.ts`.
- All laps start from `core/reference.ts` (racing line, fastest ghost's speed), never from the lap being chased.
- `physics/help.ts`: brake help, off by default. Engine braking now respects ABS. `input/feel.ts`: rumble meanings.
- `view/`: dusk world, self and driver ghosts, `lapFlash`. `audio/`: new engine and tyres, eight cues; constants in `synth.js`.
- Checked by simulated drivers only: 343 drive tests, full laps in a headless browser, 60 fps at Suzuka.

## Round 3, 26 December 2026 (owner: visuals that say prepare, how much to brake, how much to accelerate)
- `coach/` is the only source of advice: a plan per track and live `CoachNow`. Panel and notes in `game/Hud.tsx`, `game/coaching.ts`; paint and marks in `view/`.
- Sounds are gated by distance driven (`CueGate`), because the coach names the next corner while the car is still leaving the last.
- `Assists.steerHelp` (off by default, laps kept apart). Presets Relaxed, Normal, On your own: `game/presets.ts`.
- A simulated driver whose pedals follow only the coach stays on the road on all 36 tracks at 0.2 s reaction, about 7% off the clean autopilot;
  at 0.4 s it runs off now and then. 93% of stops with room for it get a warning.
- All-track check: `COACH_SURVEY=plain npx vitest run src/features/drive/coach/__tests__/survey.test.ts --silent=false --disable-console-intercept`
  (path first, or the whole app's tests run).
- Weak: without ABS the coach's braking can lock the rears; notes credit brake help to the player; Monaco's Turn 7 sign is half inside a bank;
  the replay's own Monaco garages may stand across the road (fixed for driving only).

## Round 4, 28 December 2026 (owner: improve the experience massively)
- Corner practice: `core/practice.ts` (corners, own timer, best attempts), run by `game/session.ts`. Starts 200 to 450 m before the braking point at the
  coach's speed, ends up to 150 m after full throttle, shows the result for 2 s, then puts the car back. 405 corners on 36 tracks.
- Ways in: start screen, pause menu, a row of the lap review, and D-pad down or G while driving. Way out: "Back to full laps" in the pause menu.
- `game/offer.ts`: the hint after a poor corner, once a lap, three times in all, never again once the button has been used.
- Attempts are stored under `try:`, apart from laps and by aids. When storage is full they go first; laps never make way for them.
- Targets: `core/targets.ts`. Bronze 1.06, silver 1.01, gold 0.98 of the coach plan's lap: change `SHARE` and nothing else.
  The track cards read `core/planTimes.ts`; a test fails when it no longer matches, and its header says how to write it again.
- A simulated driver following the coach earns bronze on all 36 tracks and silver on 15 (1.000 to 1.021 of the plan).
- Checked by simulated drivers, keys and a simulated pad in a headless browser: Suzuka, Monaco, Imola, Sakhir. **No person has driven it.**
- Fixed in the check: losing the graphics with the pause menu open left the car driving with no picture; "Try again" after losing the graphics
  forgot the corner or brought back an old one, and crashed after a change to a real driver; a wrong line in the review at tracks without corner names.

## Known limits
- No record that anyone has listened to the sound of rounds 2 to 4 and judged it.
- The first time the car is put back, on any track and in full laps too, one frame takes about 100 ms. It is not the ghost: `view/stage.ts` fits the
  finer car model at the first cut, and its 12 shaders are built then. Building them early (`compileAsync`) cut it to about 50 ms in a trial; not done.
- `2020_16` and `2020_9` have no corner names, so their review shows thirds of the lap and cannot lead into practice. The corner list can.
- On a busy machine these tests run out of time: `steer.test.ts`, "never much too fast" in `book.test.ts`, "every board" in `monaco.test.ts`.
- If the fastest ghost cannot be fetched, start speeds are estimated and can be up to 59 km/h too slow or 32 too fast.
- Monaco's GPU p99 is 16.6 ms at dpr 2: little headroom. Every circuit has the same invented countryside.
- With localStorage fully blocked, `src/state/ThemeContext.tsx` crashes the whole app before the game loads.
- Every ghost at a track drives the same line. Only speed and timing are the driver's own.
- The car is 14 to 30 km/h slower than VER at Suzuka T3, T4, T8 and T9 and faster at the hairpin and chicane; the lap balances.
- 14 tracks have assumed road widths, 11 are partly surveyed. One generic car for every season. No banking.
- Suzuka's run-up is about 105 m and still curving.
- The replay still has two faults fixed only for driving: the pit lane mesh stands over the road at Spa's first hairpin and by Monaco's pit lane,
  and wall arrows point backwards on right-hand walls.

## Waiting on the owner
- Drive round 4: does practice start far enough back, is 2 s right before the car goes back, is the hint welcome or a nuisance.
- Are the targets right for a person? The shares were set from simulated drivers only: compare them with your own best laps.
- Is the game mainly for the owner or for visitors? If visitors, release comes next.
- From rounds 2 and 3: is the coach early enough, is the panel in the right place, do 40 sounds a lap tire; brake and steering help, rumble, sound.
- Keep `data/external/tum-racetracks/` (LGPL-3.0) in git or not. Check that licence before publishing any track data.
