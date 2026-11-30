// Roadmap-the honest cabinet of features that are designed and routed but not yet shipped,
// because the public dataset doesn't (yet) carry the signal they need. Grouped by the data
// each cohort is blocked on, so the gap reads as a sourcing decision, not a missing feature.
// Fan view shows the same list with larger type and plain wording (FAN_GROUP_COPY / FAN_ITEM_COPY).
import { motion, useReducedMotion } from 'framer-motion'
import { useSiteMode } from '../state/viewMode'

interface RoadmapItem {
  title: string
  blurb: string
}

interface RoadmapGroup {
  blocker: string
  detail: string
  items: RoadmapItem[]
}

const GROUPS: RoadmapGroup[] = [
  {
    blocker: 'Car-position & GPS telemetry',
    detail: 'The public timing feed ships lap and sector times, not the metre-by-metre track position these need to reconstruct.',
    items: [
      { title: 'Overtake Graph', blurb: 'A directed graph of every on-track pass per race-who passed whom, on which lap and at which corner, and whether DRS did the work.' },
      { title: 'Pass-Location Heatmap', blurb: 'Where overtakes actually happen, burned onto the circuit map-the braking zones and DRS traps that decide races.' },
      { title: 'Racing Line Fidelity', blurb: "Each driver's real line scored against the optimal arc, exposing who finds cleaner geometry through the high-speed corners and who sacrifices it for momentum." },
    ],
  },
  {
    blocker: 'High-rate telemetry traces',
    detail: 'Braking, throttle and speed channels at sub-second resolution are not part of the public dataset.',
    items: [
      { title: 'Telemetry Fingerprint', blurb: "A driver's braking-and-throttle signature, corner by corner-the unmistakable shape of how they attack a lap." },
      { title: 'Driver DNA Clusters', blurb: 'Unsupervised clustering of driving style from telemetry features-which drivers are secretly twins behind the wheel.' },
      { title: 'Corner Taxonomy', blurb: 'Every corner on the calendar classified by phase and load, so corner skill can be compared like-for-like across circuits.' },
    ],
  },
  {
    blocker: 'Power-unit & weather channels',
    detail: 'ERS harvest/deploy state is never broadcast, and per-corner wind and density-altitude only arrive partially in the feed.',
    items: [
      { title: 'Energy-Management Map', blurb: 'A circuit overlay of harvest and deployment zones, with per-driver ERS strategy laid bare straight by straight.' },
      { title: 'ERS & Short-Shift', blurb: 'Where drivers lift, coast and short-shift to save energy-and what each compromise costs in lap time.' },
      { title: 'Wind & Altitude', blurb: 'How headwinds, tailwinds and thin mountain air bend lap time, estimated separately from other effects.' },
    ],
  },
  {
    blocker: 'Structured stewarding outcomes',
    detail: 'The race control messages cover 14,992 entries across all 173 races, 2018-2025. Penalties and DRS-enable windows appear inside the message text, not as decisions with a driver, a time cost and an outcome attached.',
    items: [
      { title: 'Penalty Impact', blurb: 'What every stewarding decision actually cost on track-the real gap a five-second penalty opened up.' },
      { title: 'DRS Dependency', blurb: "How much of a driver's overtaking leans on the DRS flap versus raw racecraft." },
    ],
  },
  {
    blocker: 'Not built yet',
    detail: 'More pages planned for the site.',
    items: [
      { title: 'Race Story', blurb: 'A single-race narrative dashboard-lap chart, position swaps, tyre overlay and pace decomposition, end to end.' },
      { title: 'Career Twin', blurb: 'The most statistically similar career arc to any driver, matched on season residuals.' },
      { title: 'Ghost Car Lap Chart', blurb: "Lap-by-lap gap between a driver's real race and their equal-car ghost, drawn as it unfolds." },
      { title: 'Degradation Edge Cases', blurb: 'The stints where the tyre model and reality diverged most-the honest cabinet of where it breaks.' },
    ],
  },
]

const TOTAL = GROUPS.reduce((n, g) => n + g.items.length, 0)

/** Fan wording, keyed by the Engineer heading. Anything not listed keeps its original text. */
const FAN_GROUP_COPY: Record<string, { title: string; detail: string }> = {
  'Car-position & GPS telemetry': {
    title: 'Where each car is on track',
    detail: 'Public timing gives lap and sector times, not where each car is metre by metre. These features need that.',
  },
  'High-rate telemetry traces': {
    title: 'Detailed braking, throttle and speed data',
    detail: 'Braking, throttle and speed readings several times a second are not in the public data.',
  },
  'Power-unit & weather channels': {
    title: 'Hybrid energy and detailed weather',
    detail: 'How each car collects and spends hybrid energy is never broadcast, and wind and thin-air readings for each corner only arrive in part.',
  },
  'Structured stewarding outcomes': {
    title: 'Penalties in a usable form',
    detail: 'We have the race control messages: 14,992 of them across all 173 races, 2018-2025. Penalties and DRS windows are written inside the message text, not listed with a driver, a time cost and an outcome. The safety car and flags page is built from the same messages.',
  },
  'Not built yet': {
    title: 'Also planned',
    detail: 'More pages planned for the site.',
  },
}

const FAN_ITEM_COPY: Record<string, RoadmapItem> = {
  'Overtake Graph': { title: 'Every overtake, mapped', blurb: 'Who passed whom in each race, on which lap and at which corner, and whether DRS did the work.' },
  'Pass-Location Heatmap': { title: 'Where overtakes happen', blurb: 'A track map of where passes actually happen: the braking zones and DRS straights that decide races.' },
  'Racing Line Fidelity': { title: 'Who takes the best line?', blurb: "Each driver's real line compared with the ideal one, showing who is tidier through fast corners and who gives that up to carry speed." },
  'Telemetry Fingerprint': { title: 'Driving fingerprints', blurb: 'How a driver brakes and uses the throttle, corner by corner: the shape of how they attack a lap.' },
  'Driver DNA Clusters': { title: 'Which drivers drive alike?', blurb: 'Drivers grouped by driving style, to show who is most alike behind the wheel.' },
  'Corner Taxonomy': { title: 'Types of corner', blurb: 'Every corner on the calendar sorted by type and load, so corner skill can be compared fairly between tracks.' },
  'Energy-Management Map': { title: 'Energy use around the lap', blurb: 'A track map of where each car collects and spends hybrid energy, straight by straight.' },
  'ERS & Short-Shift': { title: 'Saving energy', blurb: 'Where drivers lift off, coast and change up early to save energy, and what that costs in lap time.' },
  'Wind & Altitude': { title: 'Wind and altitude', blurb: 'How headwinds, tailwinds and thin mountain air change lap time, estimated separately from other effects.' },
  'Penalty Impact': { title: 'What did the penalty cost?', blurb: "What each stewards' decision cost on track: the real gap a five-second penalty opened up." },
  'DRS Dependency': { title: 'How much does DRS help?', blurb: "How much of a driver's overtaking relies on DRS, the rear wing flap that opens for passing." },
  'Race Story': { title: 'The story of a race', blurb: 'One race on one screen: lap chart, position swaps, tyres and where the speed came from.' },
  'Career Twin': { title: 'Career twins', blurb: 'The driver whose career looks most like another, judged by how far each ran above or below expectation, season by season.' },
  'Ghost Car Lap Chart': { title: 'The equal-car race, lap by lap', blurb: "The gap, lap by lap, between a driver's real race and a what-if version in equal cars." },
  'Degradation Edge Cases': { title: 'Where the tyre model got it wrong', blurb: 'The stints where the tyre model and what really happened were furthest apart.' },
}

function FanRoadmap() {
  const reduce = useReducedMotion()

  return (
    // The extra bottom padding keeps the floating assistant button off the last lines.
    <div className="mx-auto max-w-5xl px-4 pb-24 pt-6 sm:px-6 sm:pt-10">
      <header className="mb-8 max-w-2xl">
        <span className="font-mono text-[12px] uppercase tracking-widest text-accent">Coming soon</span>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">What is coming next?</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          {TOTAL} features are planned but not live yet. Most of them need data that the public feeds do not
          carry.
        </p>
      </header>

      <div className="space-y-10">
        {GROUPS.map((group, gi) => {
          const copy = FAN_GROUP_COPY[group.blocker] ?? { title: group.blocker, detail: group.detail }
          return (
            <section key={group.blocker}>
              <h2 className="text-lg font-semibold tracking-tight text-[rgb(var(--color-text))]">{copy.title}</h2>
              <p className="mb-4 mt-1 max-w-2xl text-[14px] leading-relaxed text-muted">{copy.detail}</p>

              <motion.ul
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
                initial={reduce ? false : 'hidden'}
                animate="show"
                variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.05 * gi } } }}
              >
                {group.items.map((item) => {
                  const plain = FAN_ITEM_COPY[item.title] ?? item
                  return (
                    <motion.li
                      key={item.title}
                      variants={{ hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }}
                      className="flex flex-col rounded-2xl border border-border bg-surface p-4"
                    >
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <h3 className="text-base font-semibold leading-snug tracking-tight text-[rgb(var(--color-text))]">
                          {plain.title}
                        </h3>
                        <span className="shrink-0 rounded-full border border-border px-2.5 py-0.5 text-[12px] font-medium text-muted">
                          Planned
                        </span>
                      </div>
                      <p className="text-[14px] leading-relaxed text-muted">{plain.blurb}</p>
                    </motion.li>
                  )
                })}
              </motion.ul>
            </section>
          )
        })}
      </div>

      <p className="mt-12 border-t border-border pt-6 text-[14px] leading-relaxed text-muted">
        Everything else on the site runs on real, published data, right in your browser. When what a feature is
        waiting for arrives, it moves from this page into the site.
      </p>
    </div>
  )
}

export default function Roadmap() {
  const reduce = useReducedMotion()
  const fan = useSiteMode() === 'fan'

  if (fan) return <FanRoadmap />

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-10 max-w-2xl">
        <span className="font-mono text-[11px] uppercase tracking-widest text-muted">Not shipped-yet</span>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Roadmap</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          {TOTAL} features are planned but not live yet. They are grouped below, mostly by the data they
          need that the public dataset does not carry.
        </p>
      </header>

      <div className="space-y-10">
        {GROUPS.map((group, gi) => (
          <section key={group.blocker}>
            <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-2">
              <h2 className="text-sm font-semibold tracking-tight text-[rgb(var(--color-text))]">
                {group.blocker}
              </h2>
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted/70">
                blocked on data
              </span>
            </div>
            <p className="mb-4 max-w-2xl text-xs leading-relaxed text-muted">{group.detail}</p>

            <motion.div
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
              initial={reduce ? undefined : 'hidden'}
              animate={reduce ? undefined : 'show'}
              variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.05 * gi } } }}
            >
              {group.items.map((item) => (
                <motion.div
                  key={item.title}
                  variants={{ hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }}
                  className="group relative flex flex-col rounded-xl border border-border bg-surface p-4 transition-colors hover:border-[rgb(var(--color-accent))]/40"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-[13px] font-semibold tracking-tight text-[rgb(var(--color-text))]">
                      {item.title}
                    </h3>
                    <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-muted/70">
                      Planned
                    </span>
                  </div>
                  <p className="text-[12px] leading-snug text-muted">{item.blurb}</p>
                </motion.div>
              ))}
            </motion.div>
            {gi < GROUPS.length-1 && <div className="h-px" />}
          </section>
        ))}
      </div>

      <p className="mt-12 border-t border-border pt-6 text-xs text-muted/70">
        Everything in the rest of the app runs on real, exported data and renders live in your browser.
        The moment a source above lands in the public pipeline, its feature graduates out of this page.
      </p>
    </div>
  )
}
