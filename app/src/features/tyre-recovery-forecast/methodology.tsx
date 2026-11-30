import { CANONICAL_DOCS_BASE } from '../../config'

export const methodologyContent = (
  <>
    <p>
      The recovery forecast looks at laps run after the estimated degradation cliff onset and asks how
      often the following laps of the same stint were quicker. It does not check whether the driver
      eased off, and it does not measure how much pace came back.
    </p>
    <ul className="list-disc pl-4 mt-3 space-y-1">
      <li><strong>What counts as a recovery</strong> (<code>recovery_flag = true</code>): the driver's
        next two laps in the stint were, on average, faster relative to the field than this one (the
        next lap alone when there is no second), by any margin.</li>
      <li><strong>Which laps are judged</strong>: only those where this lap and the next lap of the
        same stint both have a field-relative figure. The rest have no recorded outcome
        (<code>recovery_flag</code> is empty) and are left out of the rate, not counted as failures. On
        the current published data that is 4,414 of 37,420 dry post-cliff laps (11.8%): 3,105 with no
        later lap in the stint, 1,047 with no figure for the lap itself and 262 with none for the next
        lap. A stint often ends because the tyre is struggling, so the rate describes laps the car
        stayed out after.</li>
      <li><strong>Recovery rate</strong>: recoveries as a share of judged laps. On the current published
        data: Soft 49.6%, Medium 50.5%, Hard 45.6%, Ultrasoft 50.7%, Supersoft 46.0%, Hypersoft 64.2%
        (only 159 judged laps). Pure lap-to-lap noise would put it near 50%.</li>
      <li><strong>Avg recovery probability</strong>: a fixed formula, not a fitted model: a
        logistic curve in the surface/bulk ratio (50% at a ratio of 0.5), shrunk the further
        past the cliff the lap is. The table shows its average over all post-cliff laps.</li>
      <li><strong>Surface/bulk ratio</strong>: how much of the recent push load is fresh
        (surface, ~3-lap memory) against longer-lived (bulk, ~5-lap memory), each scaled so a
        steady push reads 0.5. It tops out at about 0.61, when all the push came on the current
        lap. Below 0.35 is labelled bulk-driven (hard to recover); everything above is mixed.
        There is no surface-driven label: its old 0.65 threshold could never be reached.</li>
    </ul>
    <p className="mt-3 text-muted/70">
      Source: <code>int_tyre_surface_vs_bulk_decoupling</code>. All seasons, dry compounds, post-cliff
      laps only.
    </p>
  </>
)

export const methodologyHref = `${CANONICAL_DOCS_BASE}/app/tyre-recovery-forecast`
