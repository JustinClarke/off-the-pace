import { MONACO } from './monaco'
import type { Identity } from './types'

export type { DayLight, FrontKind, Identity, Landmark, Span } from './types'

const ALL: Identity[] = [MONACO]

/** Null = no look of its own: the picture every circuit gets, by the same code. */
export const identityOf = (raceId: string): Identity | null => ALL.find((i) => i.races.includes(raceId)) ?? null
