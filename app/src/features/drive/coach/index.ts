// The coach: one plan per road, and advice for this car at this speed. Everything on screen and in the sound comes from here.
import type { Coach, LoadedTrack } from '../core/types'
import { Live } from './live'
import { makeRoad } from './plan'

export function createCoach(t: LoadedTrack): Coach {
  return new Live(t.model, makeRoad(t))
}
