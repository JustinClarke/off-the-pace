// Fan view of the Corner-Phase Skill page: the best driver in each part of a corner, three short ranked lists, then
// the caveats.
import { FanSection, InfoDisclosure, Takeaway, useDriverNames } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { CornerPhaseResult } from './transform'
import { PHASES, cornerGap, cornerTakeaway, rankPhase } from './fanTakeaway'
import PhaseList from './PhaseList'

export default function CornerPhaseFanView({ result, season }: { result: CornerPhaseResult[]; season: number }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const t = cornerTakeaway(result, season, names.short)

  return (
    <div className="flex flex-col gap-6">
      <Takeaway headline={t.headline} detail={t.detail} estimate thin={t.thin} />
      <div className="flex flex-col gap-2">
        <p className="text-[13px] leading-snug text-muted">
          Estimated seconds gained or lost per corner against the driver in the same car. Bar to the right = quicker.
        </p>
        <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
          {PHASES.map((phase) => (
            <FanSection key={phase.key} title={phase.title}>
              <PhaseList
                key={season}
                label={`Drivers ranked ${phase.where} against their teammates, ${season}`}
                items={rankPhase(result, phase).map((r) => {
                  const v = phase.value(r)!
                  return { id: r.driver_id, label: names.full(r.driver_id), value: v, valueLabel: cornerGap(v), highlight: isFavourite(r.driver_id) }
                })}
              />
            </FanSection>
          ))}
        </div>
      </div>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            Three things are measured at each corner: how late the driver brakes, the speed kept at the apex, and how early
            they get back on the throttle. A model turns each into seconds and compares it with the other driver of the same
            car at the same corner and race, so the car itself largely drops out.
          </p>
          <p>
            Safety car, pit, rain, restart and unreliable laps are left out, and one unusual corner is capped so it cannot
            dominate. A driver needs at least 100 measured corners to appear, and at least 30 for each part shown.
          </p>
          <p>
            Because the yardstick is the teammate, two teammates often mirror each other, and a weak or strong teammate
            moves the number. These are estimates; small differences between neighbouring drivers should not be read much into.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
