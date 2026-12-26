// Race replay contract. Every replay module (exporter, engine, 3D view, browser, studio) builds against this file.
// Exporter: scripts/export_replay.py. Spec: _roadmap/_replay/SPEC.md.
//
// TIME: `t` is always seconds since the race started (t = 0): lights out, or for a few races another start (core/start.ts).
// Negative = on the grid / formation lap.
// SPACE: x, y, z are metres in the circuit's own frame, y up the page (north-ish), z = height.
// MISSING: a value the source does not have is null (JSON) or the sentinel below (binary). Never 0, never guessed.

export const REPLAY_SCHEMA = 1

export type Compound = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET' | 'HYPERSOFT' | 'ULTRASOFT' | 'SUPERSOFT'

/** data/replay/index.json */
export interface ReplayIndex {
  schema: number
  races: RaceIndexEntry[]
}

/** Contains NO result fields, so the race browser cannot leak a spoiler. */
export interface RaceIndexEntry {
  raceId: string // "2019_12"
  season: number
  round: number
  name: string // "Hungarian Grand Prix"
  circuit: string
  country: string
  date: string // YYYY-MM-DD
  /** Laps planned, not laps run. */
  laps: number
  durationS: number
  /** Simplified track outline as an SVG path in a 0 0 100 100 viewBox, y down. */
  outline: string
  /** Spoiler-free facts for tags. */
  wet: boolean
  safetyCars: number
  redFlags: number
  bytes: number
}

/** data/replay/<raceId>/race.json */
export interface RaceData {
  schema: number
  raceId: string
  season: number
  round: number
  name: string
  circuit: string
  country: string
  date: string
  /** Laps the winner drove. */
  totalLaps: number
  /** Laps planned. More than totalLaps when a race was cut short, so show this one: the other gives that away. */
  scheduledLaps: number
  /** Replay window. tStart <= 0 < tEnd. */
  tStart: number
  tEnd: number
  /** UTC time of lights out, ISO 8601; null if unknown. */
  lightsOutUtc: string | null
  drivers: DriverInfo[]
  track: TrackData
  laps: LapRow[]
  stints: StintRow[]
  pits: PitRow[]
  status: StatusSpan[]
  messages: RaceMessage[]
  weather: WeatherRow[]
  moments: Moment[]
  journeys: Journey[]
  positions: PositionsMeta
  /** Data problems a viewer should know about, in plain English. */
  gaps: string[]
}

export interface DriverInfo {
  code: string // "HAM", unique in the race
  number: number
  name: string
  team: string
  teamId: string
  /** #rrggbb team colour for that season. */
  color: string
  grid: number | null // null = unknown, 0 = pit lane
  /** SPOILERS from here down. */
  finish: number | null
  status: string
  points: number | null
  /** Time the car stopped running, null if it took the flag. */
  retiredT: number | null
  hasTelemetry: boolean
}

export interface TrackData {
  /** Racing-line centreline as flat [x0,y0,z0, x1,y1,z1, ...], evenly spaced, starting at the start/finish line, closed (last point is NOT a repeat of the first). */
  centerline: number[]
  lengthM: number
  /** Clockwise screen rotation in degrees that matches the usual broadcast map. */
  rotationDeg: number
  /** s = metres along the centreline. */
  corners: { number: number; letter: string; s: number; x: number; y: number }[]
  /** Pit-lane path, flat [x,y,z,...], entry to exit; null if it could not be derived. */
  pitLane: number[] | null
  /** Sector boundaries in metres along the centreline: end of S1, end of S2. */
  sectorS: [number, number] | null
  /** Stretches where DRS was used, metres along the centreline (endS < startS wraps the line). Empty when there is no DRS data. */
  drsZones: { startS: number; endS: number }[]
}

export interface LapRow {
  d: string // driver code
  lap: number
  tStart: number
  tEnd: number | null
  timeS: number | null
  pos: number | null // position at the end of the lap
  gapS: number | null // to the leader at the line; null when lapped or unknown
  lapsDown: number
  s1: number | null
  s2: number | null
  s3: number | null
  compound: Compound | null
  tyreAge: number | null
  pitIn: boolean
  pitOut: boolean
  deleted: boolean
}

export interface StintRow { d: string; n: number; compound: Compound | null; lapFrom: number; lapTo: number; ageAtStart: number | null }

export interface PitRow { d: string; lap: number; tIn: number; tOut: number | null; laneS: number | null; from: Compound | null; to: Compound | null }

export type TrackStatus = 'green' | 'yellow' | 'sc' | 'vsc' | 'red'
export interface StatusSpan { t0: number; t1: number; status: TrackStatus }

export interface RaceMessage { t: number; lap: number | null; category: string; flag: string | null; text: string; drivers: string[] }

export interface WeatherRow { t: number; air: number | null; track: number | null; rain: boolean; windMs: number | null; windDeg: number | null }

export type MomentKind =
  | 'start' | 'pass' | 'lead-change' | 'pit' | 'safety-car' | 'red-flag' | 'retirement'
  | 'battle' | 'fastest-lap' | 'weather' | 'finish' | 'note'

/** Something worth watching. `origin: 'data'` text states only what the data shows; opinion and history come from `curated`. */
export interface Moment {
  id: string
  t: number
  /** Suggested end of the clip. */
  tEnd: number
  lap: number | null
  kind: MomentKind
  title: string
  body: string
  drivers: string[]
  /** 1 to 5. The rail shows >= 3 by default. */
  importance: number
  origin: 'data' | 'curated'
  /** Metres along the centreline, when the moment has a place. */
  s?: number | null
  source?: string
  /** Curated notes only: pinned in Studio but not written up. Never shown to viewers. */
  draft?: true
}

export type CameraView = 'map' | 'onboard' | 'chase' | 'heli'

export interface JourneyStep {
  t: number
  tEnd: number
  driver: string
  view: CameraView
  speed: number
  caption: string
  momentId?: string
}

/** A guided route through one race: the player jumps from step to step, skipping what is between. */
export interface Journey {
  id: string
  title: string
  /** Shown before the race is watched: must not reveal the outcome. */
  hook: string
  driver: string | null
  kind: 'driver' | 'battle' | 'strategy' | 'story'
  steps: JourneyStep[]
  origin: 'data' | 'curated'
  /** Curated journeys only: still being built in Studio. Never shown to viewers. */
  draft?: true
}

/**
 * data/replay/<raceId>/positions.bin, little endian, planar, driver-major in `drivers` order. n samples per driver at `hz`,
 * sample i is at t = tStart + i / hz.
 *   1. progress Float32[nDrivers * n]  laps completed + fraction of the lap (s / lengthM). 0 = the finish line that lap 1
 *      counts from. Grid cars sit near 0 on either side: some circuits start up to about 300 m past the finish line. Non-decreasing. NaN = not on track (before joining / after retiring).
 *   2. x        Int16[nDrivers * n]    decimetres, -32768 = missing
 *   3. y        Int16[nDrivers * n]    decimetres, -32768 = missing
 *   4. flags    Uint8[nDrivers * n]    bit0 in pit lane, bit1 stopped, bit2 position interpolated over a source gap > 1.5 s
 */
export interface PositionsMeta { file: string; hz: number; n: number; drivers: string[] }

/**
 * data/replay/<raceId>/car/<CODE>.bin, same n / hz / time base as positions. Little endian, planar:
 *   1. speed    Uint16[n]  km/h * 10, 65535 = missing
 *   2. rpm      Uint16[n]  65535 = missing
 *   3. throttle Uint8[n]   0..100, 255 = missing
 *   4. brake    Uint8[n]   0 | 1, 255 = missing (the source records on/off only, never pressure)
 *   5. gear     Uint8[n]   0..8, 255 = missing
 *   6. drs      Uint8[n]   0 closed, 1 available, 2 open, 255 = missing / no DRS that season
 */
export const CAR_BYTES_PER_SAMPLE = 8

/** Owner-written notes: src/features/replay/content/<raceId>.json, committed to git. */
export interface RaceNotes {
  raceId: string
  notes: Moment[]
  journeys: Journey[]
}

/** Playback clock. Time lives in a ref-like store, NOT React state: canvas and WebGL read `now()` every frame. */
export interface ReplayClock {
  now(): number
  playing(): boolean
  speed(): number
  play(): void
  pause(): void
  seek(t: number): void
  setSpeed(x: number): void
  /** Called on every animation frame while mounted, and once after each seek. Returns unsubscribe. */
  onFrame(fn: (t: number) => void): () => void
  /** Called on play / pause / seek / speed changes only. */
  onChange(fn: () => void): () => void
}

export interface CarSample {
  t: number
  speed: number | null
  rpm: number | null
  throttle: number | null
  brake: boolean | null
  gear: number | null
  drs: 0 | 1 | 2 | null
}

export interface PosSample {
  x: number
  y: number
  progress: number
  lap: number
  /** metres along the centreline, 0..lengthM */
  s: number
  inPit: boolean
  stopped: boolean
  interpolated: boolean
}

/** One race, loaded. Implemented by core/engine.ts. All sampling interpolates between samples and allocates nothing when `out` is passed. */
export interface ReplayEngine {
  race: RaceData
  /** null when the car is not on track or the data is missing at t. */
  pos(code: string, t: number, out?: PosSample): PosSample | null
  /** null until loadCar(code) has resolved, or where data is missing. */
  car(code: string, t: number, out?: CarSample): CarSample | null
  loadCar(code: string): Promise<void>
  /** Point and unit tangent on the centreline at s metres. */
  trackAt(s: number, out?: TrackPoint): TrackPoint
  /** Running order at t. Retired cars last. */
  order(t: number): OrderRow[]
  statusAt(t: number): TrackStatus
}

export interface TrackPoint { x: number; y: number; z: number; tx: number; ty: number; tz: number }

export interface OrderRow {
  code: string
  pos: number
  /** Seconds behind the leader / the car ahead: when did they pass this same point of the race. null = unknown. */
  gapLeader: number | null
  gapAhead: number | null
  lapsDown: number
  inPit: boolean
  retired: boolean
  compound: Compound | null
  tyreAge: number | null
}

/** The 3D view, default export of onboard/OnboardView.tsx (lazy loaded). */
export interface OnboardViewProps {
  engine: ReplayEngine
  clock: ReplayClock
  driver: string
  view: Exclude<CameraView, 'map'>
  onSelectDriver?: (code: string) => void
}
