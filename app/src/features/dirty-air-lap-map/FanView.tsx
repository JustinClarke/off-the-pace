// Fan view of the Lap Air Map: the answer, the lap-by-lap strip with a worded legend, then the counts and caveats.
import { Heatmap } from '../../ui/charts'
import { FanSection, InfoDisclosure, RankedBars, Takeaway, useDriverNames, type BarItem } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { LapAirStateRow } from './queries'
import { lapMapTakeaway } from './fanTakeaway'
import { FAN_AIR, airLabel, fanLapGrid } from './fanHeatmap'

export default function DirtyAirLapMapFanView({ rows }: { rows: LapAirStateRow[] }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const grid = fanLapGrid(rows)
  const t = lapMapTakeaway(grid.drivers, names.full)
  const yLabels = grid.drivers.map((d) => names.short(d.driver_id))
  const mine = new Set(grid.drivers.filter((d) => isFavourite(d.driver_id)).map((d) => names.short(d.driver_id)))

  const items: BarItem[] = grid.drivers.map((d) => ({
    id: d.driver_id,
    label: names.full(d.driver_id),
    sublabel: d.measured < d.laps ? `${d.laps - d.measured} laps with no reading` : undefined,
    value: d.dirty,
    valueLabel: `${d.dirty} of ${d.measured} laps`,
    color: FAN_AIR.dirty_air.color,
    highlight: isFavourite(d.driver_id),
  }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway headline={t.headline} detail={t.detail} estimate thin={t.thin} />
      <FanSection
        title="Who was stuck in traffic, lap by lap"
        subtitle="One row per driver, one square per lap, from the start (left) to the finish. Most dirty-air laps at the top. Scroll sideways to see every lap."
      >
        <ul className="mb-4 grid gap-x-6 gap-y-2 sm:grid-cols-2" aria-label="Colour key">
          {Object.values(FAN_AIR).map((s) => (
            <li key={s.label} className="flex items-start gap-2 text-[13px] leading-snug text-muted">
              <span aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
              <span><span className="font-semibold text-[rgb(var(--color-text))]">{s.label}:</span> {s.meaning}</span>
            </li>
          ))}
          <li className="flex items-start gap-2 text-[13px] leading-snug text-muted">
            <span aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-sm border border-dashed border-border" />
            <span><span className="font-semibold text-[rgb(var(--color-text))]">Blank:</span> no lap or no reading</span>
          </li>
        </ul>
        {/* The shared heatmap sets 10 to 11px labels inline; Fan view lifts them to 12px from outside. */}
        <div className="[&_tbody_tr>td:first-child]:!text-[12px] [&_thead_th>div]:!text-[12px] [&_thead_th>div]:!leading-none">
          <Heatmap
            xLabels={grid.laps.map(String)}
            yLabels={yLabels}
            cells={grid.cells}
            colorMode="sequential"
            showLegend={false}
            cellWidth={13}
            cellHeight={22}
            yLabelWidth={92}
            isRowHighlighted={(label) => mine.has(label)}
            renderTooltip={(cell) => {
              const row = grid.at.get(`${cell.y},${cell.x}`)
              if (!row) return null
              return (
                <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[13px] shadow-xl">
                  <p className="font-semibold text-[rgb(var(--color-text))]">{names.full(row.driver_id)}, lap {row.lap_number}</p>
                  <p className="text-muted">{airLabel(row.air_state_dominant)}</p>
                  {row.gap_ahead_min_s != null && (
                    <p className="text-muted">Closest gap to the car ahead: {row.gap_ahead_min_s.toFixed(2)}s</p>
                  )}
                </div>
              )
            }}
          />
        </div>
      </FanSection>
      <InfoDisclosure label="Dirty-air laps, driver by driver">
        <RankedBars items={items} label="Drivers ranked by laps in dirty air, most first" />
      </InfoDisclosure>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            The gap to the car ahead is estimated from car data (distance divided by speed). Each lap is split into three
            parts, and the square shows the reading that covers most of the lap; when all three differ, the one most
            affected by traffic wins. So a driver can be close behind in the middle of a lap and the square still show
            another colour.
          </p>
          <p>
            Dirty air means less than 1.5 seconds behind through the middle third. Slipstream and DRS queue mean less than
            1 second behind on a straight. The closest gap shown when you point at a square is timed differently, from when
            the two cars passed the same spot, so it may not match the colour exactly.
          </p>
          <p>
            A lap with no reading is left blank here and is not counted as clean air. The Dirty Air Cost page counts laps
            by the middle of the lap only, so its numbers will not match these.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
