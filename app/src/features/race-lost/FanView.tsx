// Fan view of "How was the race lost?": the answer, then one ranked bar per bucket (biggest loss first).
// The main bars compare with the winner where possible, else show the race totals against the field.
import {
  FanSection, InfoDisclosure, RankedBars, Takeaway, fmtSeconds, isNum, rankBy, signTone, useDriverNames,
  type BarItem, type Stat,
} from '../../ui/fan'
import type { RaceLostResult } from './transform'
import type { FinishRow, WinnerGapRow } from './fanQueries'
import { TIE_S, fieldBuckets, finishText, gapBuckets, raceLostTakeaway, type Bucket } from './fanTakeaway'

const words = (v: number) => (Math.abs(v) <= TIE_S ? 'level' : `${fmtSeconds(v, 1)} ${v > 0 ? 'lost' : 'gained'}`)

function toItems(buckets: Bucket[]): BarItem[] {
  return rankBy(buckets, (b) => b.value, 'higher').map((b) => {
    const v = b.value as number
    return {
      id: b.key,
      label: b.label,
      sublabel: b.key === 'track' ? 'not part of the total' : b.note,
      value: v,
      valueLabel: words(v),
      tone: b.key === 'track' ? 'neutral' : signTone(v, 'lower', TIE_S),
      dim: b.key === 'track',
    }
  })
}

function Bars({ buckets, label, ends }: { buckets: Bucket[]; label: string; ends: [string, string] }) {
  const items = toItems(buckets)
  const diverging = items.some((i) => i.value < -TIE_S)
  const missing = buckets.filter((b) => !isNum(b.value)).map((b) => b.label)
  return (
    <>
      <RankedBars items={items} label={label} scale={diverging ? 'diverging' : 'zero'} ends={diverging ? ends : undefined} showRank={false} />
      {missing.length > 0 && <p className="mt-2 text-[13px] text-muted">No figure for: {missing.join(', ')}.</p>}
    </>
  )
}

interface Props {
  driverId: string
  result: RaceLostResult
  finish: FinishRow[]
  gap: WinnerGapRow | null
  circuit: string
}

export default function RaceLostFanView({ driverId, result, finish, gap, circuit }: Props) {
  const names = useDriverNames()
  const winner = finish.find((r) => r.finish_position === 1)?.driver_id ?? null
  const mine = finish.find((r) => r.driver_id === driverId)
  const isWinner = winner === driverId
  const t = raceLostTakeaway({
    name: names.full(driverId),
    result,
    gap,
    winnerName: winner ? names.full(winner) : null,
    isWinner,
    finish: mine,
  })
  const against = t.view === 'gap' && gap && winner ? names.short(winner) : null

  const stats: Stat[] = []
  if (t.view !== 'empty') {
    const place = finishText(mine)
    if (place) stats.push({ label: 'Finished', value: place === 'not classified' ? 'DNF' : place, hint: place === 'not classified' ? 'not classified at the end' : 'in this race' })
    if (against && gap && isNum(gap.gap_s)) {
      stats.push(
        {
          label: 'Gap compared',
          value: fmtSeconds(gap.gap_s, 1),
          tone: signTone(gap.gap_s, 'lower', TIE_S),
          hint: Math.abs(gap.gap_s) <= TIE_S ? `level with ${against}` : `${gap.gap_s > 0 ? 'slower' : 'faster'} than ${against} on those laps`,
        },
        { label: 'Laps compared', value: gap.n_shared, hint: `of the winner's ${gap.winner_laps} counted laps` },
      )
    } else {
      stats.push({ label: 'Laps counted', value: result.nLaps, hint: 'racing laps in the totals' })
    }
  }

  const totals = fieldBuckets(result)

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        eyebrow={`The short answer · ${circuit}`}
        headline={t.headline}
        detail={t.detail}
        estimate={t.view === 'empty' ? false : 'Model split'}
        thin={t.thin}
        stats={stats}
      />

      {t.view === 'gap' && gap && winner && (
        <FanSection
          title={`Where the time went against ${names.full(winner)}`}
          subtitle={`Race seconds on the ${gap.n_shared} laps compared, biggest loss first. "Lost" means slower than the winner on that part; "gained" means the part was in this driver's favour.`}
        >
          <Bars buckets={gapBuckets(gap)} label={`Model split of the gap to ${names.full(winner)}, biggest loss first`} ends={['gained on the winner', 'lost to the winner']} />
        </FanSection>
      )}

      {t.view === 'field' && (
        <FanSection
          title="The race in six parts"
          subtitle="Race seconds against the field's typical pace each lap, biggest loss first. Track noise is shown but not part of the total."
        >
          <Bars buckets={totals} label="Race totals by part, biggest time cost first" ends={['gained', 'lost']} />
        </FanSection>
      )}

      {t.view === 'gap' && (
        <InfoDisclosure label={`All of ${names.full(driverId)}'s race, against the field`}>
          <p className="mb-3">
            Totals over {result.nLaps} counted laps against the field's typical pace each lap, not against the winner.
            Track noise is not part of the total.
          </p>
          <Bars buckets={totals} label="Race totals by part, biggest time cost first" ends={['gained', 'lost']} />
        </InfoDisclosure>
      )}

      <InfoDisclosure label="About these numbers">
        <ul className="flex list-disc flex-col gap-2 pl-4">
          <li>This is a model's split of lap time, so every part is an estimate and not a verdict on why a race was lost.</li>
          <li>Against the winner: only lap numbers where both drivers have all the figures are compared, lap for lap. Safety car, red flag and major one-off slow laps are not counted, so the total will not match the official finishing gap.</li>
          <li>Fuel is modelled by lap number, so it is normally the same for both drivers. Track noise belongs to the lap, so it cancels out.</li>
          <li>The driver part is whatever the model cannot put down to fuel, tyres, car or dirty air. Mistakes, strategy and slow laps around pit stops can end up there.</li>
          <li>Where the model has no car estimate (mostly very wet races) it counts the car as zero, so the car's pace ends up in the driver part.</li>
          <li>Against the field: each part is added up over the driver's counted laps. A driver with fewer counted laps has smaller totals.</li>
        </ul>
      </InfoDisclosure>
    </div>
  )
}
