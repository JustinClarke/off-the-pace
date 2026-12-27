// One coach a track, and the corners it is practised on. Working them out takes a moment and depends only on the road, so the
// start screen and the drive share them, however often either is opened.
import { createCoach } from '../coach'
import { practiceCorners, type PracticeCorner } from '../core/practice'
import type { Coach, LoadedTrack } from '../core/types'

const coaches = new WeakMap<LoadedTrack, Coach>()
export function coachFor(t: LoadedTrack): Coach {
  let c = coaches.get(t)
  if (!c) coaches.set(t, (c = createCoach(t)))
  return c
}

const corners = new WeakMap<LoadedTrack, PracticeCorner[]>()
export function cornersFor(t: LoadedTrack): PracticeCorner[] {
  let c = corners.get(t)
  if (!c) corners.set(t, (c = practiceCorners(t, coachFor(t).plan)))
  return c
}
