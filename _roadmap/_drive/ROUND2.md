# Time trial, round 2: race yourself

Owner, 26 December 2026: improve the experience massively, and "race against your previous time instead of keeping it so competitive,
cause Verstappen is too fast". SPEC.md still holds (facts, honesty, copy, rules for agents); this file wins where they differ.

## The idea
The game is about you getting quicker. Your own earlier lap is the default thing to chase. Real drivers stay, as an option you go and find.
- **First visit to a track:** no ghost, no delta, no red numbers. Just drive. The first counted lap becomes the lap to beat.
- **After that:** your best lap is the ghost. Beat it and the new lap takes over at the line. "Last lap" is the other choice for chasing yourself.
- **A slower lap is not a failure.** Say what improved (a sector, a corner) before what was lost.
- Laps with different aids have always been kept apart, and stay apart. Existing saved laps (`otp-drive-v1:lap:<race>:<aids>`) must keep loading.
- Every lap must start the same way whoever is being chased: run-up speed and line never come from the lap being chased (today they do, so a
  slow own lap would start you slowly).

## Contract added by the lead (core/types.ts)
`Assists.brakeHelp`, `GhostKind`, `Verdict`, `Cue`, `ViewOptions.ghostKind`, `DriveView.setGhostKind`, `DriveView.lapFlash`, `DriveAudio.cue`.
Stubs that do nothing are in `view/stage.ts` and `audio/index.ts`; their owners replace them. `core/store.ts` already saves `brakeHelp`.

## Ownership (edit nothing else; ask in your report)
| Agent | Files |
|---|---|
| Game | `game/`, `core/` except types.ts |
| View | `view/` (import from `replay/onboard/`, never edit it: the replay uses it) |
| Car | `physics/`, `input/` |
| Sound | `audio/` |
| Lead | `core/types.ts`, `App.tsx`, `replay/`, `_roadmap/_drive/*.md` |

Dev server ports: Game 5181, View 5182, Car 5183, Sound 5184. New screenshots go in `_roadmap/_drive/shots/`, prefixed `r2-`.
Baseline before this round: 254 tests in `src/features/drive` pass. If something outside your folder breaks, another agent is mid-edit: wait and retry.
