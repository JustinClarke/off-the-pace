import { useProvenance } from '../../data/provenance'
import FeaturePage from '../../ui/layout/FeaturePage'
import QualiVsRaceChart from './QualiVsRaceChart'
import { useIsFan } from '../../ui/fan'
import QualiVsRaceFanView from './FanView'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { transform, toCsvRows } from './transform'
import './queries'
import type { QualiVsRaceRow } from './queries'

export default function QualiVsRacePage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const { data, isLoading, error } = useQuery<QualiVsRaceRow[]>(
    'quali-vs-race.season',
    { season }
  )

  const fan = useIsFan()
  const result = data ? transform(data) : null

  return (
    <FeaturePage
      title="Quali vs Race Skill"
      hook="Does a driver extract more from the car over a single lap or across a full race? Residual skill measured separately in qualifying and race sessions suggests whether a driver is a one-lap specialist or a race-craft expert."
      badges={[
        {
          label: 'What It Means',
          content: 'Both axes are residuals the pace a driver adds or loses beyond what the car, tyres, fuel, and conditions already explain. Negative = faster than expected. The diagonal marks equal skill across formats.',
        },
        {
          label: 'Why It Matters',
          content: 'Points left of the diagonal: the driver\'s qualifying residual is better (more negative) than their race residual. They excel under the pressure of a single flying lap.',
        },
        {
          label: "How It's Calculated",
          content: 'Points right of the diagonal: the driver builds pace over a stint, outperforming their qualifying residual across race distance. Tyre management and racecraft show up here.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{ dataWindow: prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion, nObs: result?.points.length }}
      csvRows={result ? toCsvRows(result) : undefined}
      csvFilename={`quali-vs-race-${season}.csv`}
      isLoading={isLoading}
      error={error}
      isEmpty={result?.points.length === 0}
      fanNotes={
        <p>
          For each driver this compares how the model rates their qualifying pace with how it rates their race pace, after
          allowing for the car, tyres, fuel, traffic and conditions it can account for. It shows which day suits a driver
          more than it suits the typical driver, not who is faster overall. A single flying lap counts on Saturday; tyre
          management and racecraft over a distance show up on Sunday. These are estimates.
        </p>
      }
      fanEmptyHint="Try another season. A driver needs at least 3 weekends to appear."
    >
      {result && fan && <QualiVsRaceFanView result={result} season={season} />}
      {result && !fan && <QualiVsRaceChart result={result} />}
    </FeaturePage>
  )
}
