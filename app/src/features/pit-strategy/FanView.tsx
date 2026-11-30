// Fan view of the pit page: the usual plan and the winner's tyres in words, then the stint-by-stint chart, then the
// caveats. The chart is the shared Gantt, unchanged; its outlines and markers are model estimates.
import { Gantt } from '../../ui/charts'
import { FanLoading, FanSection, InfoDisclosure, Takeaway, useDriverNames, type Stat } from '../../ui/fan'
import { useQuery } from '../../data/hooks/useQuery'
import { compoundName, fanCompoundColor } from '../tyre-cliff-survival/fanCompounds'
import type { GanttResult } from './transform'
import './fanQueries'
import type { FanRaceFacts } from './fanQueries'
import { buildStrategies, pitTakeaway } from './fanTakeaway'

// What the shared chart draws, in plain words. It gives early stops no outline colour; a stint that did not end in a stop
// is grey.
const MARKS: [string, string][] = [
  ['Green outline', 'stopped within a lap of the estimated best lap'],
  ['Red outline', 'stayed out longer than that'],
  ['No outline', 'stopped earlier than that'],
  ['Grey outline', 'no judgement, as on the last run to the finish'],
  ['Green triangle', 'the estimated best lap to stop'],
  ['Dashed line (“cliff onset”)', 'where grip is estimated to start falling away sharply'],
]

export default function PitStrategyFanView({ result, raceId }: { result: GanttResult; raceId: string }) {
  const names = useDriverNames()
  const facts = useQuery<FanRaceFacts>('pit-strategy.fan-race-facts', { race_id: raceId })

  // Without results (still failing after retries) the takeaway counts every driver and names no winner.
  const haveResults = Boolean(facts.data?.results.length)
  const redFlag = facts.data?.redFlag ?? false
  const strategies = buildStrategies(result.stints, facts.data?.results ?? null)
  const t = pitTakeaway(strategies, { haveResults, redFlag }, names.full)

  const changeWord = redFlag ? 'tyre changes' : 'stops'
  const stats: Stat[] = []
  if (!t.thin && t.common.length) {
    stats.push({
      label: `Usual number of ${changeWord}`,
      value: t.common.join(' or '),
      hint: `${t.common.length > 1 ? `${t.commonDrivers} each` : t.commonDrivers} of ${t.counted} ${haveResults ? 'finishers' : 'drivers'}`,
    })
    if (t.winner) {
      stats.push({ label: `Winner's ${changeWord}`, value: t.winner.stops, hint: `made by ${names.full(t.winner.code)}` })
    }
  }

  // Some published stints have no tyre type (null), which the shared chart cannot draw; it gets an empty name instead.
  const chartStints = result.stints.map((s) => ({ ...s, compound: s.compound ?? '' }))
  const compounds = [...new Set(chartStints.map((s) => s.compound))]

  return (
    <div className="flex flex-col gap-6">
      {facts.isLoading ? (
        <FanLoading />
      ) : (
        <Takeaway headline={t.headline} detail={t.detail || undefined} thin={t.thin} stats={stats} />
      )}
      <FanSection
        title="Who ran which tyres, and when"
        subtitle="One row per driver (three-letter code), from lap 1 on the left to the finish. Each bar is one set of tyres."
      >
        <ul aria-label="Tyre colours" className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
          {compounds.map((c) => (
            <li key={c} className="flex items-center gap-1.5">
              <span aria-hidden className="h-3 w-3 rounded-sm" style={{ backgroundColor: fanCompoundColor(c) }} />
              {c ? `${compoundName(c)} (${c.charAt(0)})` : 'Tyre not recorded'}
            </li>
          ))}
        </ul>
        <p className="text-[13px] text-muted">Outlines and markers are estimates. Tap or hover a bar for details.</p>
        <dl className="mb-4 mt-1 grid gap-x-6 gap-y-1 text-[13px] leading-snug text-muted sm:grid-cols-2">
          {MARKS.map(([mark, meaning]) => (
            <div key={mark}>
              <dt className="inline font-medium text-[rgb(var(--color-text))]">{mark}:</dt> <dd className="inline">{meaning}</dd>
            </div>
          ))}
        </dl>
        <p className="mb-2 text-[12px] text-muted sm:hidden">Swipe sideways to see the whole race.</p>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tyre stints by driver, lap by lap">
          {/* The shared chart's own two keys are worded for engineers; the plain key above replaces them. */}
          <div className="min-w-[600px] [&>div>div:nth-child(1)]:hidden [&>div>div:nth-child(3)]:hidden">
            <Gantt stints={chartStints} totalLaps={result.totalLaps} compoundColor={fanCompoundColor} />
          </div>
        </div>
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <p>
          Stops are counted from the recorded sets of tyres: a driver with two sets made one stop. The summary counts
          classified finishers, because a car that retired early had less time to stop. Finishing positions come from the race
          results.
        </p>
        <p className="mt-2">
          The judgement on each stop comes from a model that looks for the stop lap giving the lowest total race time, allowing
          for tyre wear, the time lost in the pit lane and the chance of a safety car. It is an estimate, not a verdict on the
          team. It can count stopping too early as a cost, as well as stopping too late.
        </p>
        <p className="mt-2">
          There is no judgement where a set of tyres did not end in a stop, or where there is no wear estimate for that tyre.
          An early stop can be a reply to a rival close behind. &ldquo;Optimum
          sharpness&rdquo; in the pop-up says how much one lap stood out from the rest: when it is low, the exact lap barely
          mattered.
        </p>
      </InfoDisclosure>
    </div>
  )
}
