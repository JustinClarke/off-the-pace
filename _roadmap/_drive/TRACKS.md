# Track identity: tracker

Make each circuit look like the real place. One circuit at a time, in this order. Started 27 December 2026.
Read [HANDOFF.md](HANDOFF.md) first. Update this file whenever a step finishes.

**Now: Monaco accepted by the owner ("ok for now", 27 December 2026). Next circuit: Spa, photos, once the owner has driven round 4 ([corner practice and targets](ROUND4.md)), which is built but not yet driven by a person.** Done: 1 of 30 circuits.

## Steps for each circuit
| Step | Who | Finished when |
|---|---|---|
| Photos | Haiku agent | 20 to 30 checked photos covering the lap, each with its source and licence. Reference only: never in the repo or the game |
| Brief | Opus agent | `tracks/<circuit>.md` ranks what to change, add and remove, with positions on the lap |
| Build | Sonnet agent | Built from the brief; drive tests, `tsc` and eslint pass; frame time no worse than before |
| Check | Lead | Before and after pictures compared from the same places, in `shots/` prefixed `id-<circuit>-` |
| Owner | Owner | Driven and accepted |

Mark a step `doing`, `done`, `redo` or `stuck`, and say why under Notes. Empty = not started. Start the next circuit only when the owner has accepted this one.

## Shared work, done during Monaco
| Item | State |
|---|---|
| A settings file for each circuit; a circuit without one looks as it does today | done: `view/identity/`, read by the scenery from batch A on |
| Record frame time before any change | done: graphics chip p50 3.25 ms, p99 6.0 to 12.6 ms over four runs, 55 draw calls, 179,564 triangles |

## Circuits
Groups are only a first guess at what can share scenery. Each brief settles it from the photos.

### First four: one of each kind of place
| # | Circuit | Races | Photos | Brief | Build | Check | Owner |
|---|---|---|---|---|---|---|---|
| 1 | Monaco | `2025_8` | done | [done](tracks/monaco.md) | done | done | done |
| 2 | Spa-Francorchamps | `2025_13` |  | | | | |
| 3 | Suzuka | `2023_16`, `2025_3` |  | | | | |
| 4 | Sakhir | `2020_16`, `2025_4` |  | | | | |

### Streets and city
| # | Circuit | Races | Photos | Brief | Build | Check | Owner |
|---|---|---|---|---|---|---|---|
| 5 | Baku | `2025_17` |  | | | | |
| 6 | Marina Bay | `2022_17`, `2025_18` |  | | | | |
| 7 | Las Vegas | `2025_22` |  | | | | |
| 8 | Jeddah | `2025_5` |  | | | | |
| 9 | Miami Gardens | `2025_6` |  | | | | |
| 10 | Melbourne | `2025_1` |  | | | | |
| 11 | Montréal | `2025_10` |  | | | | |
| 12 | Sochi | `2021_15` |  | | | | |

### Desert and coast
| # | Circuit | Races | Photos | Brief | Build | Check | Owner |
|---|---|---|---|---|---|---|---|
| 13 | Lusail | `2025_23` |  | | | | |
| 14 | Yas Island | `2020_17`, `2025_24` |  | | | | |
| 15 | Zandvoort | `2025_15` |  | | | | |
| 16 | Portimão | `2021_3` |  | | | | |

### Woods, hills and parkland
| # | Circuit | Races | Photos | Brief | Build | Check | Owner |
|---|---|---|---|---|---|---|---|
| 17 | Monza | `2025_16` |  | | | | |
| 18 | Imola | `2025_7` |  | | | | |
| 19 | Spielberg | `2025_11` |  | | | | |
| 20 | Mugello | `2020_9` |  | | | | |
| 21 | Nürburgring | `2020_11` |  | | | | |
| 22 | Budapest | `2025_14` |  | | | | |
| 23 | Le Castellet | `2022_12` |  | | | | |

### Open circuits and the rest
| # | Circuit | Races | Photos | Brief | Build | Check | Owner |
|---|---|---|---|---|---|---|---|
| 24 | Silverstone | `2025_12` |  | | | | |
| 25 | Barcelona | `2020_6`, `2022_6`, `2025_9` |  | | | | |
| 26 | Austin | `2025_19` |  | | | | |
| 27 | São Paulo | `2025_21` |  | | | | |
| 28 | Mexico City | `2025_20` |  | | | | |
| 29 | Shanghai | `2025_2` |  | | | | |
| 30 | Istanbul | `2021_16` |  | | | | |

## Notes
- Monaco, 27 December 2026: 30 photos and a circuit map kept from Wikimedia Commons, covering nearly the whole lap. Gap: no photo of the tunnel exit. Most were taken with the road open, not in race week. They sit in a temporary folder outside the repo.
- Monaco brief, 27 December 2026: the lap was laid over a satellite photo, so places are good to about 20 m. Tunnel at s 1490 to 1870; the exit is fairly sure, the entrance less so.
- **Owner, 27 December 2026: "we're going for that authentic Monaco feel so keep it real."** Taken as: daylight, walls close to the road, paving that drives like road. For Monaco only; other circuits stay as they are until their turn.
- Monaco walls, 27 December 2026: at most 2 m from the road, set in `drive/core/street.ts`. Older Monaco laps stay in storage but no longer count, because the track is different. Simulated drivers who follow the coach touch nothing, even 0.2 s late; at 0.4 s late they hit the wall at five corners. Hitting a wall does not void a lap.
- Monaco brief rewritten, 27 December 2026, for daylight and close walls. Batches: A light and street, B harbour, buildings and tunnel, C landmarks, trees, shade, the Rock and mountain.
- Monaco batch A checked and accepted, 27 December 2026: daylight, paving, rail, fence, boards. Graphics chip p50 3.2 to 3.9 ms over three runs. One run had a single 117 ms frame, not explained yet. Not checked: calm mode, brake light at 60 m, a drive by a person.
- Monaco chicane, 27 December 2026: right-hand wall opened to 8 m, s 2070 to 2175. New surface `paving`: drives like road, but all four wheels on it voids the lap, everywhere on a street circuit. Layout is now `w2c`, so Monaco laps start again.
- Monaco batch B checked and accepted, 27 December 2026: harbour, yachts, fronts, hillside, tunnel. Seven fixes sent back with batch C, among them sea hidden at Portier, tunnel tiles too coarse, windows too big. Graphics chip p50 3.0 to 3.7 ms, but another game was running on the machine, so time it again when idle. Loading went from about 350 to 520 ms. Not checked yet: shimmer and flicker in motion.
- Monaco finished, 27 December 2026: landmarks, trees, blue stands, building shade, the Rock, mountain. Pictures: `shots/id-monaco-after-*`. 725 drive and replay tests pass. Suzuka and Spa pictures have no pixel changed.
- Monaco, known weak points: from the climb the wall and fence hide the harbour; building fronts are flat and painted; near windows, rails and grid paint shimmer at speed; tunnel light is brown-orange; loading takes about 0.55 s (0.35 before); our code's slowest 1% of frames take 2.4 to 2.6 ms (limit 2.0, though Suzuka also measured 2.2 that day).
- For the next circuits: Monaco took four builder runs. `view/identity/` holds the settings; paving, rails, fences, town blocks, water, boats, tunnel, trees, stands, daylight and shade can be reused.
