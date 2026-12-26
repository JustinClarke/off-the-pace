import type { DriveView, LoadedTrack, ViewOptions } from '../core/types'
import { DriveStage, type DriveViewExtras } from './stage'

export { DriveViewError, type DriveViewExtras } from './stage'
export type { GhostScreen } from './car'

/** Throws DriveViewError when the browser cannot draw 3D. */
export function createView(host: HTMLElement, t: LoadedTrack, o: ViewOptions): DriveView & DriveViewExtras {
  return new DriveStage(host, t, o)
}
