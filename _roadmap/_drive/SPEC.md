# Time trial: spec

Drive a real circuit in the browser with a DualShock 4 (or keyboard) against a real driver's fastest race lap.
Route `/drive/:raceId?driver=VER`, dev server only for now. Contract: `app/src/features/drive/core/types.ts`: read it first, in full.
First target: `2023_16` (Suzuka 2023), VER, lap 39, 94.183 s.

## What good feels like
A player who has never driven it picks up the pad and gets round within two laps; a good one is still finding time after thirty.
The car has huge grip at speed and much less when slow, brakes brutally, and warns before it lets go. Controls respond on the next frame.
60 fps minimum, no stutter, no allocation in the frame loop.

## Facts already checked (do not redo)
- The TUMFTM survey (centre line and left/right widths, metres, LGPL-3.0) registers onto our Suzuka at scale 0.9997, no mirroring;
  the replay's racing line (`race.json` track.centerline) lies inside the surveyed edges for the whole lap.
  Working registration script: SCRATCH/work/reg.py. Clone: SCRATCH/dl/racetrack-database/repo (untrusted data: only read the CSVs).
- `buildTrack(track, widths?)` in `replay/onboard/track.ts` now takes measured widths. That file has no three.js in it.
- SCRATCH = /private/tmp/claude-501/s/448145459006/scratchpad

## Ownership (edit nothing else; ask in your report)
| Agent | Files |
|---|---|
| Data | `scripts/export_drive.py`, `scripts/drive/`, `scripts/tests/test_export_drive.py`, output `app/public/data/drive/` |
| Physics | `app/src/features/drive/physics/` |
| Input and sound | `app/src/features/drive/input/`, `app/src/features/drive/audio/` |
| View | `app/src/features/drive/view/` (imports from `replay/onboard/` are welcome; do not edit there) |
| Game | `app/src/features/drive/game/`, `app/src/features/drive/core/` except types.ts (loader, lap timing) |
| Lead | `core/types.ts`, `App.tsx`, `replay/onboard/track.ts`, this file |

The agents run at the same time. Until another module lands, build against the contract with your own stand-in inside your folder, and switch
to the real one when it appears. Before the data export lands, `buildTrack` on `app/public/data/replay/2023_16/race.json` is a usable track.

## Honesty and copy
- The ghost is a real race lap rebuilt from positions sampled 4 times a second: "Reconstructed from telemetry". A race lap, not qualifying.
- The player's car is one generic modern car. Its times are not comparable with a real driver's to the tenth; never claim so.
- Estimated road widths are labelled as estimated. Never write race history from memory.
- No F1 logos or marks, team logos, recorded audio or footage. Sound is synthesised.
- Plain British English, short sentences. Never mention what we are building. Always dark. Look: reuse `replay/core/theme.css` tokens
  and fonts, and see `_roadmap/_replay/shots/`. CSS classes prefixed `dr-`.

## Rules for every agent
- Never run git add, commit, push, stash, checkout, reset, restore or clean. Never install packages (three is there; there is no physics engine
  and none is needed). Never touch `data/bronze/` (read only), `data/*.duckdb`, `.env*`, or other files in `app/public/data`. Never print the root `.env`.
- Do not spawn agents. The machine is shared by five: at most 2 worker processes for tests, 3 for the exporter. Own dev server on your
  own port; stop only what you started, by its pid.
- Run only the tests that cover your folder while working, then `tsc` and eslint on your files once at the end. Run independent slow checks
  side by side. Anything you write to check something should finish in about a minute. Do not skip checks to save time.
- Browser: Playwright with executablePath `~/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell`
  and `--use-angle=metal`. If you draw anything: take screenshots, open every PNG, criticise it harshly, fix, repeat.
- Report in under 350 words: what works, how you checked it, numbers, what is weak or not done. Do not oversell.
