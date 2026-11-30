import { StatTiles, plural, type Stat } from '../../ui/fan'
import { summariseCompound } from './fanTakeaway'
import { compoundName } from './fanCompounds'
import type { SurvivalTransformResult } from './transform'

interface Props {
  result: SurvivalTransformResult
}

/** Engineer view: how many of one race's stints on one compound ran past the expected cliff. Counts only, no curve. */
export default function TyreCliffCounts({ result }: Props) {
  const { compound, stintObservations, unknownStints, actualStintCount, nStints } = result
  const counts = summariseCompound(compound, [
    ...stintObservations.map((s) => ({ stint_length: s.endLap, cliffed: s.cliffed })),
    ...unknownStints.map((s) => ({ stint_length: s.endLap, cliffed: null })),
  ])
  const stats: Stat[] = [
    { label: 'Stints', value: actualStintCount, hint: 'clean stints on this compound' },
    { label: 'Ran past the expected cliff', value: counts.cliffed, hint: "by the tyre model's marker" },
    { label: 'Ended before it', value: counts.stints - counts.cliffed, hint: 'does not show how long the tyre would have lasted' },
    { label: 'Not known', value: counts.unknown, hint: 'no recorded tyre age' },
  ]

  return (
    <section aria-label={`${compoundName(compound)} stint counts`} className="flex flex-col gap-3">
      <StatTiles stats={stats} />
      <p className="text-xs text-muted">
        Counts for one race and one compound. A stint counts as past the cliff once its tyre age passes the onset set in
        the tyre model. It is a model marker, not a drop measured from lap times.
        {nStints != null && <> The track&rsquo;s tyre model was fitted from {plural(nStints, 'stint')}.</>}
      </p>
    </section>
  )
}
