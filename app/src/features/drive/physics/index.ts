import { DEFAULT_ASSISTS, type Assists, type CarPhysics, type LoadedTrack } from '../core/types'
import { Car } from './car'
import { SPEC, type CarSpec } from './spec'

export { SPEC, type CarSpec }

export function createCar(t: LoadedTrack, a: Assists = DEFAULT_ASSISTS, spec: CarSpec = SPEC): CarPhysics {
  return new Car(t.model, t.file.track.drsZones, a, spec)
}
