// What the 3D view needs to know to show two laps on one road. The duel fills it in; nothing here is worked out twice.
import type { CarTime } from './motion'

export interface VersusCar {
  /** Unique in the pair. The same driver can be here twice. */
  key: string
  driver: string
  /** Short name on the bodywork and on the tag. */
  label: string
  color: string
  /** Tyre colour, #rrggbb. null = no data. */
  tyre: string | null
  /** Metres right of the racing line. Both cars share one line, so the space between them is drawn, not measured. */
  lane: number
}

/** Where braking begins, as wide as the data is unsure. `side` null = the two are too close to call. */
export interface BrakeBand { side: 0 | 1 | null; fromM: number; toM: number }

export interface Versus {
  /** The viewer's car, then the rival's. */
  cars: [VersusCar, VersusCar]
  /** Race time each car is showing at duel time t. */
  timeOf: CarTime
  /** Seconds the viewer's car is ahead at the point of the track it has reached. NaN = not known. */
  gapAt(t: number): number
  /** Colour (0..255) and strength (0..1) of the road at s metres. */
  paint(s: number, out: { r: number; g: number; b: number; a: number; rival: boolean }): void
  bands: BrakeBand[]
  /** Pixels that something else covers: a box at the top right, and a strip along the bottom. */
  clear: { w: number; h: number; foot(): number }
  /** Where both cars are set level, in metres, when one corner is watched. null = at the line. */
  levelM(): number | null
}

/** "0.12 s ahead", said of the rival. */
export function rivalGap(gap: number): string {
  if (Number.isNaN(gap)) return ''
  return Math.abs(gap) < 0.005 ? 'level' : `${Math.abs(gap).toFixed(2)} s ${gap > 0 ? 'behind' : 'ahead'}`
}
