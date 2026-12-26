# Time trial, round 3: the coach

Owner, 26 December 2026: "it's all great, but to help with driving let's have visuals that tell you to prepare, how much to brake and how much to
accelerate while exiting the corner. Other aids are welcome too." SPEC.md and ROUND2.md still hold; this file wins where they differ.

## The idea
A player should know three things without thinking: **get ready**, **how hard to brake**, **how much throttle on the way out**.
- One source of advice: `coach/`. Road, dashboard, sound and notes all show the same `CoachPlan` and `CoachNow`. Nobody else computes a braking point.
- Read in the corner of the eye at 300 km/h: position, size, colour and movement before words; words are one or two, never a sentence while driving.
- Never colour alone: brake and throttle also differ by shape and place. Brake = red, prepare = amber, throttle = green.
- The braking point is for THIS car at THIS speed. Advice must be right: advice that puts a player who follows it off the road is a bug.
- Levels: off, light (when), full (when, how much, how fast, where). Default full; `Settings.coach`, `Settings.coachSound`. It is not a driving aid:
  it never touches the car and does not split saved laps. `Assists.steerHelp` does touch the car, so it does.
- Never blocks the road ahead or the corner. Calm (reduced motion) = no flashing or pulsing.

## Ownership (edit nothing else; ask in your report)
| Agent | Files | Port |
|---|---|---|
| Coach | `coach/` | 5181 |
| Dash | `game/`, `core/` except types.ts | 5182 |
| Road | `view/` | 5183 |
| Car and sound | `physics/`, `input/`, `audio/` | 5184 |
| Lead | `core/types.ts`, `App.tsx`, `replay/`, `_roadmap/_drive/*.md` | |

`coach/index.ts` starts as a stand-in that says nothing. The Coach agent lands a rough working version there first, then improves it.
New screenshots: `_roadmap/_drive/shots/` prefixed `r3-`. Baseline: 343 tests in `src/features/drive` pass.
