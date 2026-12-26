# Time trial: handoff, 26 December 2026

Read this, then [SPEC.md](SPEC.md) and [ROUND2.md](ROUND2.md), [ROUND3.md](ROUND3.md), then `app/src/features/drive/core/types.ts`. Nothing is committed.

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

## Known limits
- The owner drove round 1. Round 2 has not been driven by a person or on a pad, and its sound has not been listened to.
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
- Drive rounds 2 and 3: is the coach early enough, is the panel in the right place, do 40 sounds a lap tire; brake and steering help, rumble, sound.
- Keep `data/external/tum-racetracks/` (LGPL-3.0) in git or not. Check that licence before publishing any track data.
