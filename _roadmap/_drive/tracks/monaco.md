# Monaco (`2025_8`): scenery brief

For the agent who builds it. Read [HANDOFF.md](../HANDOFF.md) and the rules in [SPEC.md](../SPEC.md) first. All paths are under `app/src/features/drive/view/` unless said.
Goal: an authentic Monaco on a sunny race afternoon. A player knows it from any still picture of the lap. Every other circuit must look exactly as it does today.

**How to read this.** `s` = metres round the lap (length 3303.56). L / R = the driver's left / right. "Past" = metres outside the wall (the end of `vergeL` / `vergeR`). "Yaw" = the game's heading in degrees.
P7 = photo 07. Photos are private reference: never copy one into the repo or use one as a texture. **GK** = from general knowledge, not seen in a photo.
Colours are sRGB hex; shaders work in linear light, so convert with `new THREE.Color(hex)`. "Linear" marks numbers that go straight into a shader. No real names, logos or sponsor text. Plain coloured panels are fine.

**Facts that shape everything**
- The road is 10 m wide. The walls stand 7 m from the centre almost everywhere, so the corridor is 14 m. `buildTrack` gets this from `streetOf` in `drive/core/street.ts`. Do not change it, and never call `buildTrack` for Monaco without it.
- The strip between road and wall drives, sounds and grips like road (`TrackModel.paved`), so it should look like street.
- Places come from laying the lap over the satellite picture (30). Six corners miss by 5 to 22 m. Trust places to about 20 m.
- Heights: 0 at the pool, 2.5 m at the line, 41 m at the square (s 900), 6.4 m level through the tunnel to s 1950, 1.2 m on the harbour front.
- "Measured" = computed on today's track model with these walls.

## 1. What makes it Monaco, by recognition for the cost

| # | Thing | Cost |
|---|---|---|
| 1 | Sun, blue sky, blue water with rows of white yachts on the left, s 1870 to 2900 | 2 draws, about 9k triangles |
| 2 | Steel rail and fence tight against the road, no grass anywhere | no new draws |
| 3 | Apartment fronts right behind the rail, and a town climbing the hill | 1 draw, about 9k triangles |
| 4 | The tunnel: a dark amber bend with a row of lamps, sea through the openings, a bright exit | 1 draw, about 5k triangles; it hides sky |
| 5 | The climb, then the cream hotel, casino and palms at the top | in the draws of 3 and 7 |
| 6 | The hairpin with the big hotel outside it and the pink tower below | in the same draws |
| 7 | Umbrella pines along the start straight, over the pit wall | replaces thousands of trees |
| 8 | Grey mountain behind the town; the Rock ahead from the pool to Rascasse | sky shader and ground shape |

## 2. The lap

"Now" everywhere = grass strip, mixed board and rail walls, 24 m floodlight masts every 54 m, woods, open country, dusk. Only extras are listed.

| s | Side | Now | Should be | Photos | Sure? |
|---|---|---|---|---|---|
| 3000 to 3303, 0 to 100 | L | open, generic stand | apartment fronts 22 to 28 m high, cream and salmon, blue awnings, shops below; s 2990 to 3080: pale curved building, upright concrete ribs (medium) | 02, 04, 28, 30 | high |
| same | R | garages 6 m high | umbrella pines, then the pit building with a red roof edge and glass upper floor | 03, 04, 24, 30 | high |
| 3030 to 3050 | over | nothing | plain green footbridge | 27, 28 | exists: high; place ±20 m |
| 100 to 190 | L | open | round tower, 12 floors, planted roof; salmon slab block beside it | 05, 06 | medium |
| 190 to 260 (T1) | R, ahead | empty | pines, low blue-seated scaffold stand | 05, 06 | medium |
| 260 to 640 (climb) | L | trees | unbroken fronts 14 to 28 m high, balconies | 07, 30 | high |
| 260 to 640 | R | grass bank | rail and fence only, then a drop, harbour and hillside in view | 07, 08, 30 | high |
| 560 to 640 | L | trees | cream arcade, round-headed windows, balustrade | 08 | medium |
| 690 to 775 (T3) | L | woods | low curved arcade with awnings, palms, tall round-fronted cream hotel behind | 09, 30 | high |
| 790 to 850 (T4) | R | open | casino: ornate cream block, green roofs, two small domed towers | 09, 30 | place high; faces not seen |
| 775 to 880 | L | woods | cream hotel, 6 floors, grey mansard roof, glass canopy | 10, 30 | high |
| 860 to 900 | R | woods | round garden with palms | 10, 30 | high |
| 910 to 1100 | L | open | terrace of 4 to 6 floor buildings | 30 | medium |
| 1010 to 1200 | R | woods | dense broad-leaved garden behind iron railings: keep trees here | 11, 12, 30 | high |
| 1105 to 1130 (T5) | L | open | tan tower, rounded balconies | 11 | medium |
| 1214 to 1300 (T6) | R | open | large stepped hotel, 5 floors, dark glass, planted balconies | 13, 29, 30 | high |
| 1240 to 1265 | L (inside) | grass | brick, palms and agaves in a round planter | 14, 29 | high |
| 1325 to 1375 | R | trees | pink tower, 9 floors, blue balconies | 14, 15, 29, 30 | high |
| 1400 to 1485 (T8) | L | woods | open sea beyond the rail | 29, 30 | high |
| 1490 to 1870 | all | open sky | **tunnel, section 4** | 17, 18, 30 | exit high, entrance medium |
| 1870 to 2060 | L | woods | wide quay, low white building with decks, then yachts | 30 | high |
| 1870 to 2080 | R | brown brick drum | cream retaining wall, buildings against it | 19, 30 | medium |
| 2060 to 2160 (T10, T11) | both | grass | open paved quay L, wide paving R, solid red kerb | 19, 30 | high |
| 2060 to 2140 | R | wall | white and grey striped fronts, round bay windows | 20 | medium |
| 2145 to 2330 | R | grass bank | cream apartments, long balconies, some pines | 19, 30 | high |
| 2130 to 2520 (T12) | L | woods | quay edge, yachts moored stern-on, nearest of the lap | 19, 21, 30 | high |
| 2380 to 2520 | R | bare | long blue-seated scaffold stand, no roof; pines and flats above | 21, 22 | high |
| 2520 to 2700 (T13 to T16) | R | dark blank garage back | pool deck, scaffold stand, pit building behind | 23, 24, 30 | medium |
| 2700 to 2870 | L | woods | quay, small boats | 26, 30 | high |
| 2600 to 2900 | ahead | sky | the Rock: wooded cliff, old town along the top, round bastion | 01, 03, 23, 24 | high |
| 2870 to 2930 (T18) | R (inside) | grass | two-floor cream restaurant, tiled roof | 25, 26 | high |
| 2960 to 3010 (T19) | R (inside) | grass | two tall clipped cypresses, dark screen on legs | 27, 28 | high |

## 3. Daylight

### How it is switched on
- **Leave `DUSK_GLSL`, `buildSky` and `lightRig` untouched.** Add `day.ts` with `DAY_GLSL`: the same uniforms and the same three functions (`horizonAt`, `fogged`, `daylight`), plus `shadeAt`.
- `toDay(root, u, day)` runs once in `stage.ts`, after everything is built and before `warm()`. It walks the materials and swaps the exact text of `DUSK_GLSL` (and `FOG_GLSL` in `effects.ts` and `Glow`) for `DAY_GLSL`, then makes the small swaps listed below. A swap that is not found is an error in the test, as `SWAPS` does today.
- It is called only when `identity.light === 'day'`. No other circuit reaches any of this, so their shader text stays byte for byte the same.
- Materials that hold the block today: walls, fence and bridge underside (`walls.ts`), road (`roadPaint.ts`), marks, signs, sky, kit, trees, ground, banks and gantry (`world.ts`), ghost (`car.ts`), garages. New Monaco materials take `DAY_GLSL` directly.

### The light
| Thing | Value |
|---|---|
| Sun | 60° up, yaw -17°: late May at 15:00, the hour of the race start (hour is GK; position computed). Direction to it (-0.146, 0.866, 0.478). Shadows point to yaw 163° and are 0.58 of the height long. The sun is never in view |
| Why not later | At 16:00 the start straight is almost wholly in shade (measured 97 to 100%). At 15:00 it is about half, and 93% of the lap's centre line outside the tunnel is sunlit |
| `daylight(n)`, linear | sun (1.15, 1.08, 0.92) × max(n·sun, 0) × `shadeAt` + sky (0.30, 0.39, 0.56) × (0.62 + 0.38 n.y) + bounce (0.10, 0.09, 0.07) × max(-n.y + 0.3, 0) |
| Exposure | 1.0 outside (1.2 elsewhere). `renderer.toneMappingExposure` is a number, so changing it costs nothing |
| Sky | overhead `#3f78bd`, middle `#79a3d2`, horizon `#b9d3ea`. A few thin white clouds from the present noise, cover 0.3 at most. No stars, no glow, no town lights |
| Haze | toward the horizon colour, never × 0.66. `uFogK` 0.00055 for Monaco. Distant hills then come out near `#879dad`, as in the photos |
| Sea and harbour | near `#265362`, open `#1a4f6e`, mirrored sky by glancing angle, small sparkles toward the sun within 150 m. Calm: ripples and sparkles stand still |
| Car lights | `low` becomes the sun: `#fff0d8`, intensity 2.6 × shade, from the sun's direction. `flood` becomes sky fill: `#cfe0f5`, steady 0.5. `environmentIntensity` 0.8. The intensities are guesses: tune until white paint matches the white edge line |
| `lightRig` for day | new `dayRig`: blue dome, pale ground, one bright patch at the sun, no floodlight strips |
| Glows | none on street lamps. Start lights and rear light × 1.6, with a dark housing behind them. Glow adds light, so it is weak on sunlit road: the brake light must still read at 60 m |
| Streaks | at most 0.12 (0.30 at dusk). Calm stays 0 |
| Lap flash | wall strip × 2.6, not 1.9. Sparks only add light and vanish against the sky, so give them cover 0.8 in day. No crowd camera flashes. Calm rules unchanged |
| Smoke, dust | lit pale `#c9c6bf` |

### Shade
There are no shadow maps in the game today, only a soft dark patch under the car. A live shadow map would redraw the town each frame, so bake instead.
- At load, for 2048 places along the lap × 16 across the corridor, cast one ray at the sun against the boxes, landmarks, tunnel and tree crowns. Store one byte, soften the edges by about 1 m. Aim for under 150 ms.
- The road and walls read it with one texture fetch (`shadeAt`). Fronts and ground use only n·sun and a painted dark foot.
- The car reads the same array on the processor at its (s, lat), eased over 0.15 s (0.5 s when calm), and it scales the sun light. Shade edges on the lap are few (4 on the centre line outside the tunnel), so nothing flickers. Pine crowns: use one smooth patch per group, never dapples.
- The patch under the car is 1.6 times darker and pushed 0.5 m along the shadow direction. In shade or tunnel it returns to the middle.

### Road colours and the coach's paint
Sunlit road `#626365`, in shade `#1c2b3f`, rubbered line `#404142`, white line `#e2e4e6`. The photos run from `#454749` to `#7b7c7d` in sun.
Contrast (brightness ratio, computed with the game's tone curve; 3 is the least allowed for a mark):

| Paint, linear | Sun | Rubbered | Shade | Tunnel | Against its dark edge |
|---|---|---|---|---|---|
| Red, today (1.10, 0.035, 0.02) | **1.5** | 2.6 | 3.7 | 2.5 | 5.2 |
| Red, day (1.25, 0.03, 0.02) | **1.6** | 2.8 | 3.9 | 2.6 | 5.5 |
| Amber, day (1.25, 0.60, 0.02) | 3.3 | 5.6 | 7.8 | 5.3 | 11.1 |
| Green, day (0.05, 1.05, 0.22) | 4.0 | 6.8 | 9.5 | 6.5 | 13.5 |
| Pale guide, day (0.55, 1.0, 1.15) | 4.4 | 7.5 | 10.4 | 7.1 | 14.8 |

- **Red alone fails on sunlit road.** So every coach shape gets a near-black edge (linear 0.006, 0.008, 0.010), 0.14 m wide and never thinner than 1.5 pixels, drawn under the colour. The same for the old guide arrows.
- **Move the light before the paint.** The last line of the road shader multiplies everything by the light, paint included. In day the light must go on the road just before the guide and coach block, so paint keeps one brightness in sun, shade and tunnel.
- Upright marks (`marks.ts`) keep their dark rim; make it 1.5 times wider. Pale paint on pale paving is weak (1.0 to 1.8), so the rim does the work there.
- Wall-top strip: white enamel, linear (0.62, 0.63, 0.64) × light, not a lamp. Wall arrows white on near-black. Signs: white parts at linear 0.75 × light, never under 0.45 in shade.

## 4. The tunnel

**Where: s 1490 to 1870.**
- **Exit 1870, ±15 m, fairly sure.** Photo 30 shows open road from s 1868 to 1875 on, and the heights agree.
- **Entrance 1490, ±25 m, less sure.** The picture is cut off before about s 1510, and T8 turns until about 1450. No photo shows the entrance from outside (P17 is taken inside it), and **none shows the exit**. Both mouths are GK: a plain square concrete frame.

**Section** (one mesh along the track samples, one draw)

| Part | Size and look |
|---|---|
| Ceiling | flat, 5.6 m above the road. Concrete `#93847c`, a joint every 12 m, dark ducts along the left third |
| Right wall | past 0.4 m, floor to ceiling, rail in front. Tiles 0.6 × 0.3 m `#efe3d4` in 8 m panels, concrete `#77716a` between, a dark doorway 5 m wide about every 60 m (P17, P18) |
| Left wall | past 2.8 m, a narrow walkway behind the rail. Solid to 1.1 m, open from 1.1 to 3.8 m, solid above; posts 0.8 m wide every 6 m (P17). Openings are real holes (`discard`), sea seen through |
| Lamps | one row on the right, 5.2 m up, 5.8 m from the centre. 1.2 m long every 3 m, alternating white `#fff1dc` and amber `#ffb052` (P17) |
| Mouths | concrete frame 1.2 m thick, `#b9b2a6`. A block stands on the roof from s 1500 to 1650, its foot 8 m above the road (P13, 30) |
| Top | flat deck at 8 m, brick terrace colour: seen from the climb |

**Light inside.** Constant, linear (1.0, 0.70, 0.40) on every surface, 1.4 times stronger on the tiles. The road comes out near `#534122`, before exposure; the photos have `#5f3f28` to `#8e5a17`. Sun 0, sky 0, no road sheen, haze at 0.4 of normal. Daylight reaches in 25 m from each mouth, fading smoothly, and 2 m in from the openings as a soft constant band, not one patch per opening. Car: sun 0, fill `#ffc890` at 1.1, `environmentIntensity` 0.3, eased over 25 m. Set numbers only; make no objects in the frame loop.

**Exposure and the bright exit.** Drive it by place, not by time, so it cannot pump or overshoot: 1.0 outside, rising smoothly to 1.35 between s 1495 and 1560, falling back to 1.0 between s 1860 and 1930 (0.9 s at 290 km/h). The harbour is too bright for a moment, then settles. **Calm:** 1.0 to 1.12 only, over 150 m each way. Ease for 0.3 s after a jump or restart.

**No flicker.** At 80 m/s lamps 3 m apart pass 27 times a second. Light on car, road and walls never pulses. Beyond 25 m, and always when calm, draw the lamps as one continuous strip.

**Cameras.** Measured: chase reaches 2.4 m above the road (3.1 with the car 3 m off centre), far 4.0 m. Both are held 0.55 m inside the walls. Add up to 0.7 m for jolts: the 5.6 m ceiling clears both.

**Board 9** is at s 1724 L. Here use a smaller board, 3.4 × 1.7 m, bottom 2.2 m up, centre past 1.1 m. It fits between wall and ceiling and is seen from 160 m before the turn-in.

**Cost.** About 5k triangles and one cheap shader in place of sky and trees. I expect it to be no dearer, but have not measured it. From s 1540 to 1800 the hillside and pit side can be hidden; the sea side cannot.

## 5. What to change

### Must
| # | Item | What to build | Where |
|---|---|---|---|
| M1 | Settings | Section 6 | `identity/` |
| M2 | Daylight | Section 3, without the shade bake | new `day.ts`, `stage.ts` |
| M3 | Remove | Woods, tree lines, generic stands, gravel beds, floodlight masts | `planWorld`, by settings |
| M4 | Paving | From the road edge out: the kerb or white line; then the same asphalt, slightly paler and unrubbered, `#77767a`, to 1.4 m; then a kerbstone 0.3 m `#b8b2a6` and 0.3 m of paving slab `#a4a199` at the foot of the rail. In s 1235 to 1310 L brick `#815442` instead. Beyond the wall, stone `#b9a78c`. No grass, earth or gravel at all | a second set of swaps beside `SWAPS` in `roadPaint.ts`, chosen by settings; text for other circuits unchanged |
| M5 | Walls | 85% galvanised rail, 3 rails, `#a3a7a4`. 15% plain panels in 24 m runs: `#1c4f8a` `#1f6b52` `#c23b2e` `#d9b52c`. No concrete runs. Orange-red end post `#d8452a`, 0.3 m wide, every 96 m. Keep arrows, reflectors, top strip and flourish | `wallMaterial` in `walls.ts`, by the same kind of swap |
| M6 | Fence | Both sides all round, except in the tunnel, mouths ± 3 m. Same shape. Wire `#8d9396` | `fence` in `plan.ts` |
| M7 | Boards | **Brake boards** 2.8 × 1.4 m, centre past 1.9 m, bottom 1.7 m up: wholly behind the wall. **Corner boards** 4.8 × 2.4 m, centre past 1.8 m, bottom 2.2 m up: they reach at most 0.6 m inside the wall (measured), over paving and above any car. Draw them after the fence, or the mesh veils them | `signs.ts`, sizes from settings, defaults = today's |
| M8 | Water | One flat polygon at y -1.6. Shoreline: left wall + 12 m from s 1450 to 2885, but + 30 m for s 1880 to 2060, eased over 20 m each end (code it from the track), then world x, z: (-147, 484) (20, 440) (151, 390) (330, 470) (700, 800) (1400, 300) (900, -900) (450, -480). Measured: no road point is in the water, and it is never nearer than 12 m to a wall. Lower every ground vertex inside it, or within 16 m, to y -5 but never one within 10 m of a wall | new `water.ts`; ground edit straight after `buildTerrain`, before `Heights` |
| M9 | Quay | Strip from the left wall to the shoreline, 0.35 m below the road, stone `#b5ad9d`, then straight down to y -5. Bollards painted in the shader. Same s range, not in the tunnel. It must cover the road's skirt | in `water.ts`, built like `buildBanks` |
| M10 | Yachts | Two instanced shapes: motor yacht (hull, two stepped decks, mast; at most 44 triangles), small boat (at most 20). White `#eef1f2`, dark window band `#1b2530`. Big 25 to 45 m, small 8 to 14 m. Stern-on both sides of each pier, spaced beam + 1.5 m. Piers, world x, z: A (-228, 116) to (-186, 401); B (-197, 119) to (-142, 389); C (131, 8) to (153, 148); E, small boats, (-40, 321) to (-2, 452). Shore row s 2180 to 2640, sterns 3 m from the quay: 55 fit. Drop any boat within 8 m of a wall or not wholly over water. Measured room: A 49, B 66, C 32, E 50. Use about 110 big on the piers, 55 on the shore, 50 small | in `water.ts` |
| M11 | Front rows | One instanced box with a roof lip; size, colour, seed per instance. Front drawn in the shader: 3.1 m floors, 3.4 m bays, balcony slab and rail with a painted shadow under it, shutters, glass `#3b4652` with some sky in it, shops at street level. Cream `#dccdaa`, sand `#c9b48a`, salmon `#d09d8a`, white `#e4e1d8`, orange `#c98f68`. Awnings `#3d67b0` on a fifth of the start straight. **Past 2 m, but 4.5 m within 8 m of any board** (boards reach 4.2 m behind the wall). 16 to 26 m long, 12 m deep where it fits, gaps 0 to 3 m, foot at the ground minus 1 m. Heights in section 2, else 14 to 24 m. Low white building: L s 1900 to 2020, past 8, 12 m deep, 8 m high | new `town.ts`; placing in `plan.ts` |
| M12 | Hillside | Raise the ground inland and scatter 450 more boxes, 8 to 14 m wide, 12 to 40 m high, denser low down. Inland = left of s 3000 to 1100 only. Ground height = lowest road within 400 m + 0.38 × (distance to the nearest road − 60), at most 130 m, never within 60 m of a road | ground edit with M8; boxes in M11's draw |
| M13 | Tunnel | Section 4 | new `tunnel.ts` |

**Where the harbour-side fronts (R) must stay low.** The climb runs above them. Tops at most 1 m below it, measured: 30 m high at s 1885 to 2005, 25 at 2085, 17 at 2205, 11 at 2265, 8 at 2305, 5 at 2345. Depth 10 m at s 2305 and 6 m at 2325 to 2345. **No fronts at all on R s 2085 to 2145 nearer than past 7 m**: closer ones hide boards 10 and 11.

### Should
| # | Item | What to build |
|---|---|---|
| S1 | Shade | The bake in section 3 |
| S2 | Trees | Same billboard code, second atlas: umbrella pine (flat wide crown on a bare leaning trunk, width 0.95 of height), broad evergreen (0.9), clipped cypress (0.22), palm (0.75). Pines `#3a422e` lit to `#8ca076`. About 400. Pines 11 to 14 m, past 2 m, every 9 m, R s 3075 to 3260 and 2150 to 2400 where no front stands. Evergreens R s 1010 to 1200. Palms L s 690 to 780, R s 860 to 900 and 1235 to 1300. Two cypresses, 9 m, R s 2985. Crowns may lean over the wall by 1.5 m if the lowest leaf is 5 m up, never over the road |
| S3 | Landmarks | One merged mesh, one draw, M11's material, at most 6k triangles. Each was measured to fit. Width along the road × depth × height. Casino R s 812, past 6, 44 × 20 × 15, roof `#5f8f7d`, two 6 m domed towers. Hotel L, five joined blocks at s 782, 804, 826, 848, 870, past 2.5, each 21.5 × 16 × 24, mansard `#5b6068`, glass canopy. Round hotel L s 735, past 14, radius 18, 28 high; in front an arcade of 10 m blocks every 11 m, s 690 to 767, past 1.5, 4 deep, 4.5 high. Round tower L s 145, past 3, radius 13, 38 high. Tan tower L s 1118, past 5 (board 5 is in front of it), 20 × 14 × 36, `#a08a68`. Stepped hotel R s 1244, past 6, 60 × 16 × 18. By world place, long side along the heading: pink tower (376, -392), 120°, 22 × 18 × 30, `#d8b5a5`, balconies `#4f7f97`; restaurant (-186, 505), 90°, 18 × 8 × 7, roof `#a8553a`. No signs on any |
| S4 | Scaffold stands | No roof, open tube frame, seats `#3d67b0`, crowd in half. R s 2380 to 2480, past 1, 8 m deep, 6 m high; s 2480 to 2520, past 4.5, 6 m deep, or it hides board 13. R s 2560 to 2660, **past 6**, 6 m deep: nearer, it hides the 100 and 50 boards. Nothing fits at s 2540 to 2560 |
| S5 | The Rock | Ground raised to 55 m in an ellipse centred on world (60, 575), half axes 210 and 70, long axis (0.97, -0.25), sides at 60 degrees, `#4a5a3a` with grey rock `#8d8a80`. On top 40 boxes, 8 to 14 m high, and a round bastion (radius 9, 14 high) near (-100, 590) |
| S6 | Mountain | In the day sky: 10 to 14 degrees above the horizon, centred on yaw -104°, fading out by ± 75°; `#879dad` with a wooded foot `#475856`. Yaw 76 ± 80°: a flat sea horizon, `#455c6e` |
| S7 | Stone banks | `buildBanks` takes a colour and course size: `#c6a991`, 0.45 m courses, blind arches 5 m wide every 8 m below the top 3 m. Replaces the brown drum at s 1840 to 2130 |
| S8 | Street lamps | Pole 8 m, two arms 1.6 m, `#4a3f3a`, past 1.0 m, every 36 m, unlit. None in the tunnel or within 6 m of a board (P1, P23) |
| S9 | Kerbs | Keep red `#dd605f` and white. At s 2085 to 2135 solid red, white ends (P19) |
| S10 | Pit building | Red roof line `#c0392b`, 0.5 m, glass upper floor; back wall as a cream front, not flat grey. By `lightGarages` |

### Could
Two footbridges (green `#1f6b52` at s 3040, blue `#2a86c8` at s 2915): underside at least 6.5 m up, legs outside the walls. Pool deck with turquoise water, R s 2600 to 2650. Dark screen inside T19. Cranes on the skyline (P7, P19). Flags at the hairpin (P29).

### Sight lines: what gives way
- `Clearance` keeps 210 m chords clear, which would empty L s 650 to 850 and the hairpin. For Monaco **that rule goes** for buildings and pines. Corners are blind, as they are in life.
- The boards do not give way. Measured in plan, along the racing line, with the main fronts, big landmarks, stands and tunnel placed as in this section: every brake board is in view from at least 150 m. Corner boards 1, 3, 5, 6, 7, 10 to 14 and 18 are in view from 230 m before the turn-in, 9 from 160, 15 to 17 from 104 to 124. The shortest are 2 from 100 m (flat out, no braking), 4 and 8 from 68 m, 19 from 60 m: 1.4 s for board 2, 1.6 to 3.3 s for the others. Pines, the restaurant and small things were not in that check; the test in section 9 must include them.
- The coach's brake line and brake mark lie on the straight before the corner, so they stay in view. The turn-in, apex and exit marks may be hidden round a bend until the car is nearer. That is right.

### Run-off
**Chicane: done by the lead.** The right-hand wall opens to 8 m from the road edge, s 2070 to 2175, eased over 15 m at each end (`open` in `street.ts`). Nothing of ours stands in it. T1 stays closed until there is a better photo.
Paving is its own surface: it drives like road, but all four wheels on it voids the lap.

## 6. Settings file

`view/identity/types.ts`, `monaco.ts` and `index.ts` exist. Null still means today's picture by today's code path. Data only: no three.js. Keep the present type and add or change:

```ts
export interface DayLight {
  sun: { yaw: number; up: number }; exposure: number; fogK: number        // degrees; 1.0; 0.00055
  sunColour: [number, number, number]; skyColour: [number, number, number] // linear
  zenith: string; middle: string; horizon: string
  shade: boolean                                                          // bake building shade
}
export interface Identity {
  races: string[]
  light?: 'dusk' | 'day'
  day?: DayLight                                                          // needed when light is 'day'
  verge?: { kind: 'paved'; asphalt: string; slab: string; kerbstone: string; foot: number; brick?: { colour: string; spans: Span[] }; skirt: string }
  boards?: { brake: [number, number]; corner: [number, number]; brakePast: number; cornerPast: number; brakeFoot: number; cornerFoot: number; small?: Span & { size: [number, number]; past: number } }
  look?: number                                                           // metres of sight line kept clear of buildings; 210 if not said, 0 = none
  fence?: 'some' | 'all'
  keepClear?: (Span & { past: number })[]                                 // no fronts nearer than this
  lamps?: { kind: 'mast' | 'street'; high: number; past: number; every: number; lit: boolean }
  tunnels?: { from: number; to: number; high: number; right: number; left: number; open: 'L' | 'R' | null; lampSide: 'L' | 'R'; exposure: number }[]
  // walls, bank, woods, gravel, stands, town, trees, ground, water, bridges, sky, landmarks: as in types.ts now
}
```

Monaco only: the landmark shapes, the pier list, the Rock's place and the numbers in `monaco.ts`. Everything else is general and can serve other circuits.

## 7. Budget

Measured with the present walls at 1440 × 900, dpr 2, headless, coach full, ghost on. Three `perf.mjs` runs, two `cost.mjs` runs.

| | Baseline | Limit after |
|---|---|---|
| Frame gap over a lap | p50 and p99 16.67 ms; 1, 0, 0 frames over 20 ms | the same, no more than 2 over 20 ms |
| Graphics chip per frame, p50 | 7.0, 4.1, 3.4 ms (first run high, cause not known) | middle of three runs at most 4.8 |
| p99 | 12.0, 13.1, 13.0 ms | at most 13.5 in the worst of three |
| `cost.mjs` mean / p90 | 3.40 / 3.65 and 3.31 / 3.51 ms | at most 4.2 / 4.8 |
| Dearest place | 5.7 ms at s 3028, then 3.7 ms at s 220: it did not repeat | no place over 6.5 in both runs |
| Draw calls | 55 in a lap; 54 to 66 in the stills | 63 and 74 |
| Triangles | 177,862 in a lap; up to 223,314 in the stills | 230,000 and 290,000: raised after batch A, where the chip had time to spare |
| Code per frame, p99 | 1.9 to 2.0 ms | no worse |

The display holds the frame gap at 16.67 ms, so that row alone hides trouble. Judge on the chip's p50 and the `cost.mjs` mean. Never run two timings at once.
Removed: 5,927 trees down to about 400 (-11k triangles and much overdraw), masts and generic stands. Added, estimated: town 9k, boats 8k, fence 7k, tunnel 5k, landmarks 6k, water and quay 4k. Fill is the likelier limit. If over: landmarks to 3k, then boats to 120, then hillside boxes to 300. Never cut signs, marks or dpr.

## 8. Risks

| Risk | Answer |
|---|---|
| Stacked roads: the climb is 26 to 56 m from the harbour road and 11 to 32 m above it. The strands nearly touch at T5 to T7 | `Clearance.room` for all four corners and the middle of every box. Rows will break at L s 1150 to 1350, L 750, R 2550 and R 2690: that is right |
| Hairpin planter | At most 6.7 m of room inside, at world (346, -351). Palms there only, crowns within 3 m |
| Things over the road | Only the tunnel, bridges and gantry: at least 5.4 m above any point between the walls. Boards: at least 2.2 m, and 0.6 m inside the wall at most |
| Paving looks like more road | True to life now, but the car hits the wall 2 m past the line. The white line and the pale strip at the foot of the rail must read at 60 m |
| White washed out | No surface but glints and lamps may reach pure white. Check pale fronts in sun: at most `#f2efe6` |
| Water through ground, or ground through water | The ground grid is 15 m. The quay must cover the join; look at s 2130, 2500 and 2885 |
| HUD text over a bright scene | Check every readout over sky, water and pale fronts. Report it if one fails: the HUD is outside this brief |
| Reduced motion | Section 3 and 4 name a calm version of each effect. Boats never bob in any mode |
| Start-up time | New shaders are built in `warm()`. Placing boxes and baking shade: under 300 ms together |

## 9. Acceptance

**Pictures.** `../shots/id-monaco-walls-<place>.png` is the starting point (`id-monaco-before-` is the older, wider road). Take `id-monaco-after-<place>.png` the same way: 1440 × 900, dpr 1, guide, ghost and coach off, `d.arrive(s, 200)` (add the lap length if s < 260), own port, script based on `dev/shoot.mjs` with `?race=2025_8`.

| Place | Camera, s | Must show |
|---|---|---|
| start | chase 3240 | sunlit flats left, pines and pit building right |
| stedevote | chase 120 | round tower left, 50 board whole and behind the wall |
| climb | chase 430 | fronts left, hillside, harbour side open right |
| casino | chase 800 | hotel left, casino right, board 4 clear |
| mirabeau | chase 1070 | garden right, tan tower ahead, board 5 clear |
| hairpin | onboard 1215 | stepped hotel ahead, palms, board 6 clear and not filling the view |
| portier | chase 1375 | blue sea ahead, pink tower right |
| tunnel-in | chase 1460 | dark mouth, building above, sea left |
| tunnel-mid | onboard 1660 | lamps curving right, tiles, openings left, board 9 clear |
| tunnel-out | chase 1840 | bright mouth, harbour and town beyond |
| chicane | chase 2050 | yachts left, wide paving right, red kerb, boards 10 and 11 clear |
| tabac | onboard 2280 | yachts close on the left, town above |
| pool | chase 2620 | the Rock ahead, no blank grey wall |
| rascasse | chase 2840 | the Rock, restaurant inside the corner |

Also: five with the coach full, chase, at s 60, 1000, 1180, 1960 and 2660 (red must stand out in sun and in shade); one with the coach full at s 1700; the far camera at s 1660; and s 1850, 1880, 1910, 1940 for the exposure. Show the 14 to someone without a caption: they should say Monaco for at least 10.

**Tests** (in `__tests__/identity.test.ts`; existing tests stay unchanged and pass)

| For | Test |
|---|---|
| M1, M2 | The recorded hashes for `2023_16`, `2025_13` and `2025_3` still match. `identityOf` is null for every race but `2025_8` |
| M1 | The Monaco track model, built with `streetOf`, hashes the same before and after |
| M2 | After `toDay` no material holds `DUSK_GLSL` or `FOG_GLSL`, and every swap found its text |
| M2 | From the numbers in `monaco.ts` and the paint colours: amber, green and guide at least 3 to 1 on sunlit road; every coach colour at least 5 to 1 on its dark edge |
| M4, M5 | Every string the paved and wall sets replace is found. The visible wall is still at `vergeL` / `vergeR` |
| M6 | At least 95% of samples outside the tunnel have a fence on each side |
| M7 | No brake board has a point inside a wall. No corner board reaches more than 0.7 m inside one, or lower than 2.1 m |
| M8, M9 | No water point is inside a wall; ground still below the road everywhere (reuse the first test in `clear.test.ts`) |
| M10 | Every corner of every boat is over water and 8 m from any wall |
| M11, M12, S3, S4 | Every corner of every box is at least 0.4 m outside every wall, the pit lane included; the height limits on R s 1875 to 2400 hold |
| M7, M11, M13 | From the racing line, the view to each brake board is clear from 120 m, and to each corner board from 60 m before its turn-in |
| M13 | Every tunnel point between the walls is at least 5.4 m up, none outside s 1485 to 1875. Exposure by place has no step over 0.02 per metre, and stays at or under 1.12 when calm |
| S1 | Shade is 0 to 1; the lit share of the centre line outside the tunnel is 80 to 97% |

Then `tsc`, eslint, `perf.mjs` three times and `cost.mjs` twice against section 7, and `hitch.mjs` for stutter when the tunnel is first seen.

## 10. Build order

Each step leaves the game working. Stop and report if a step breaks the budget. The lead checks between batches.

**Batch A: the light and the street**

1. Hashes and the settings file (being finished now). Nothing changes on screen.
2. M2 daylight, with the coach's dark edges and the contrast test. Every later colour depends on it.
3. M3 remove, M4 paving, M5 walls, M6 fence, M7 boards, S7 banks.
4. *Check:* 14 pictures, 5 coach pictures, timings, and a drive. Is it a sunny street, and is every mark easy to read?

**Batch B: the place**

5. M8 water with the ground edit, M9 quay, M10 yachts. Measure s 2200 to 2320.
6. M11 front rows, then M12 hillside. Measure.
7. M13 tunnel: shape, then light, then exposure. Measure.
8. *Check:* pictures, board visibility test, timings, a drive through the tunnel in normal and calm mode.

**Batch C: the character**

9. S3 landmarks, S2 trees, S4 stands, S10 pit building.
10. S1 shade, once everything that casts it is in place.
11. S5 the Rock, S6 mountain and sea horizon, S8 lamps, S9 kerbs.
12. *Check:* after pictures, all tests, timings. Could items only if the chip's p50 is still under 4.3 ms.

## 11. Still a guess
The tunnel entrance and the look of both mouths; the casino's faces; T1's run-off; the car's light intensities; the tunnel's exposure of 1.35; triangle estimates; what the tunnel, water and shade cost per frame.
