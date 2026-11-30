// Fan view of the degradation timeline: answer, one expected-wear line for a chosen tyre, then the caveats.
import { useState } from 'react'
import { LineWithCIRibbon } from '../../ui/charts'
import { ChoiceChips, FanSection, InfoDisclosure, Takeaway, fmtSeconds, plural, type Stat } from '../../ui/fan'
import { compoundName, fanCompoundColor } from '../tyre-cliff-survival/fanCompounds'
import type { DegradationProfileRow } from './queries'
import type { CompoundProfile } from './transform'
import { MIN_STINTS, cliffSentence, degradationTakeaway, summariseWear } from './fanTakeaway'

export default function DegradationFanView({ rows, profiles }: { rows: DegradationProfileRow[]; profiles: CompoundProfile[] }) {
  const wear = summariseWear(rows, profiles)
  const t = degradationTakeaway(wear)
  const [picked, setPicked] = useState<string | null>(null)
  const shown = profiles.find((p) => p.compound === picked) ?? profiles.find((p) => p.compound === t.lead) ?? profiles[0]
  const shownWear = wear.find((w) => w.compound === shown?.compound)
  const counts = new Map(rows.filter((r) => r.compound === shown?.compound).map((r) => [r.lap_in_stint, r.lap_count]))

  const stats: Stat[] = wear.slice(0, 4).map((w) => ({
    label: compoundName(w.compound),
    value: w.stints < MIN_STINTS ? 'Too few' : fmtSeconds(w.lossS),
    hint: w.stints < MIN_STINTS ? `only ${plural(w.stints, 'stint')}` : `slower a lap than new by lap ${w.typicalLap} (estimate)`,
    tone: w.stints < MIN_STINTS ? 'warn' : undefined,
  }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway headline={t.headline} detail={t.detail} thin={t.thin} estimate stats={stats.length > 1 ? stats : undefined} />

      {shown && (
        <FanSection
          title={`How ${compoundName(shown.compound)} tyres fade`}
          subtitle="Expected seconds a lap slower than a new tyre. Higher line = slower."
        >
          {profiles.length > 1 && (
            <div className="mb-4">
              <ChoiceChips
                label="Tyre"
                value={shown.compound}
                options={profiles.map((p) => ({ value: p.compound, label: compoundName(p.compound) }))}
                onChange={setPicked}
              />
            </div>
          )}
          <div className="-mx-3 sm:mx-0" role="img" aria-label={`Expected pace loss by lap for ${compoundName(shown.compound)} tyres`}>
            {/* No band here: the spread between stints is given in the pop-up instead. */}
            <LineWithCIRibbon
              data={shown.points.map((p) => ({ x: p.x, y: p.y, lo: null, hi: null }))}
              xLabel="laps on this set of tyres"
              yLabel="seconds slower a lap"
              color={fanCompoundColor(shown.compound)}
              yFormatter={(v) => `${v.toFixed(1)}s`}
              height={280}
              renderTooltip={(p) => (
                <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[13px] shadow-xl">
                  <p className="font-semibold">Lap {p.x} of a stint</p>
                  <p className="text-muted">{p.y === null ? 'Not known' : `about ${fmtSeconds(p.y)} slower than new`}</p>
                  <p className="text-muted">{plural(counts.get(Number(p.x)) ?? 0, 'stint')} at this point</p>
                </div>
              )}
            />
          </div>
          <p className="mt-2 text-[13px] leading-snug text-muted">
            {shownWear ? `${plural(shownWear.stints, 'stint')} on this tyre. ` : ''}
            {cliffSentence(shown.cliffOnsetDisplay, 'The model')} A flat stretch late in the line is where the model stops
            adding wear because it has no measurements that far past the cliff, not a tyre that has stopped fading.
          </p>
        </FanSection>
      )}

      <InfoDisclosure label="About these numbers">
        <p>
          The line is what a tyre model expects each lap on the tyres to cost compared with a new set, averaged over the
          stints in this race. The model is fitted for each track, tyre and season. It is not a measurement from lap
          times, so treat it as an estimate. Safety car laps, wet laps, laps into and out of the pits and unusual laps
          are left out.
        </p>
        <p className="mt-2">
          Later laps rest on fewer stints, because many cars stop before then, so the right-hand end of the line is the
          least reliable. A few laps past the cliff the model has nothing measured, so it holds the figure level rather than
          guessing further. “By lap N” in the headline is the last lap that at least half of the stints reached.
        </p>
      </InfoDisclosure>
    </div>
  )
}
