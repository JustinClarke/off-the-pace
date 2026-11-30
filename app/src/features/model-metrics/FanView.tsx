// Fan view of the model scores: how many beat a simple guess, one card per model, whether the likely range can be
// trusted, where the models struggle, then the caveats (with the model file's own notes kept word for word).
import { FanSection, InfoDisclosure, Pill, StatTiles, Takeaway, fmtCount, fmtPct, fmtSeconds, type Tone } from '../../ui/fan'
import type { ModelMetricsResult } from './transform'
import {
  VERDICT_LABEL, metricsCaveats, metricsTakeaway, modelCopy, qualityOf, rangeVerdict, verdictOf, weakGroups, type Verdict,
} from './fanTakeaway'

const VERDICT_TONE: Record<Verdict, Tone> = { better: 'good', unsure: 'warn', unchecked: 'warn', not: 'bad' }

export default function ModelMetricsFanView({ result }: { result: ModelMetricsResult }) {
  const t = metricsTakeaway(result)
  const better = result.models.filter((m) => verdictOf(m) === 'better').length
  const weak = weakGroups(result.cohorts)
  const cal = result.calibration
  const seasons = result.training_seasons

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate="Model scores"
        stats={result.models.length === 0 ? undefined : [
          { label: 'Clearly better', value: `${better} of ${result.models.length}`, hint: 'models that beat a simple guess' },
          { label: 'Test season', value: result.evaluation_season, hint: 'where the scores come from' },
          {
            label: 'Laps learned from',
            value: fmtCount(result.n_training_rows),
            hint: seasons.length ? `${Math.min(...seasons)} to ${Math.max(...seasons)}` : 'past seasons',
          },
        ]}
      />

      {result.models.length > 0 && (
        <FanSection
          title="Model by model"
          subtitle="Each model against a simple guess. The scores differ from model to model, so do not compare one card's figure with another's."
        >
          <ul aria-label="Prediction models" className="grid gap-3 md:grid-cols-2">
            {result.models.map((m) => {
              const copy = modelCopy(m.name)
              const q = qualityOf(m)
              const v = verdictOf(m)
              const iv = m.interval
              return (
                <li key={m.name} className="flex flex-col gap-2 rounded-xl border border-border bg-[rgb(var(--color-bg))] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[15px] font-semibold text-[rgb(var(--color-text))]">{copy.name}</h3>
                    <Pill tone={VERDICT_TONE[v]}>{VERDICT_LABEL[v]}</Pill>
                  </div>
                  <p className="text-[13px] leading-snug text-muted">{copy.predicts}</p>
                  <p className="text-[15px] leading-snug text-muted">
                    <span className="mr-1.5 text-2xl font-bold tabular-nums tracking-tight text-[rgb(var(--color-text))]">{q.value}</span>
                    {q.meaning}
                  </p>
                  <p className="text-[12px] leading-snug text-muted">
                    {q.scores} Simple guess: {copy.guess}.
                    {iv?.foldsWon != null && iv.nFolds != null && ` Ahead in ${iv.foldsWon} of ${iv.nFolds} test rounds.`}
                  </p>
                </li>
              )
            })}
          </ul>
        </FanSection>
      )}

      {cal && cal.n > 0 && (
        <FanSection
          title="Can you trust the likely range?"
          subtitle="For tyre time loss the models give a range, not just one number. It should catch the real figure about as often as it claims."
        >
          <p className="mb-4 text-[15px] leading-relaxed text-[rgb(var(--color-text))]">{rangeVerdict(cal)}</p>
          <StatTiles
            stats={[
              { label: 'Inside the range', value: fmtPct(cal.conformal_empirical_coverage), hint: `aim: ${fmtPct(cal.nominal)}` },
              { label: 'Typical range width', value: fmtSeconds(cal.mean_interval_width), hint: 'of time lost over five laps' },
              { label: 'Laps tested', value: fmtCount(cal.n), hint: 'not used to build that test model' },
            ]}
          />
        </FanSection>
      )}

      {weak.length > 0 && (
        <FanSection
          title="Where the predictions struggle"
          subtitle="In these groups of laps at least one model did worse than the simple guess. Small groups swing a lot."
        >
          <ul aria-label="Groups where a model struggles" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {weak.map((g) => (
              <li key={g.id} className="rounded-xl border border-border bg-[rgb(var(--color-bg))] px-4 py-3">
                <span className="block text-[14px] font-medium text-[rgb(var(--color-text))]">{g.label}</span>
                <span className="block text-[12px] text-muted">{g.laps}</span>
              </li>
            ))}
          </ul>
        </FanSection>
      )}

      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          {metricsCaveats(result).map((c) => <p key={c}>{c}</p>)}
          <p>Which inputs each model leans on, and every raw score, are in the Engineer view.</p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
