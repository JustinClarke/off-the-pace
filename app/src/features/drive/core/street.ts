// Circuits run on public roads: walls close beside the road, and paving between the two instead of grass.
import type { StreetRoad } from '../../replay/onboard/track'

export interface Street extends StreetRoad {
  /** Laps driven between different walls are not comparable. A change here starts a new book; the old laps stay in storage. */
  layout: string
}

const STREETS = new Map<string, Street>([
  // Photographs show the rail a metre or two from the edge of the road almost everywhere.
  // At the harbour chicane they show wide paving beyond the red kerb.
  ['2025_8', { wall: 2, open: [{ from: 2070, to: 2175, side: 'R', wall: 8 }], layout: 'w2c' }],
])

export const streetOf = (raceId: string): Street | undefined => STREETS.get(raceId)
