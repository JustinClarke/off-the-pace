/**
 * "Try:" chips and first-load defaults for pages that open on a picker.
 *
 * Everything here is derived from the options a page has already loaded, so a default
 * or a chip can never point at data that is not there. Nothing is written to the URL:
 * pages use `urlValue || defaultValue` as the effective selection, so an explicit URL
 * value always wins.
 */
export interface PickOption { value: string; label: string }
export interface Chip { value: string; label: string }

interface Famous { re: RegExp; short: string }

// Memorable circuits, in the order a chip row should prefer them.
const FAMOUS: Famous[] = [
  { re: /monaco/i, short: 'Monaco' },
  { re: /silverstone/i, short: 'Silverstone' },
  { re: /spa|francorchamps/i, short: 'Spa' },
  { re: /monza|nazionale/i, short: 'Monza' },
  { re: /suzuka/i, short: 'Suzuka' },
  { re: /interlagos|paulo|jos[eé] carlos pace/i, short: 'Brazil' },
  { re: /yas marina|abu dhabi/i, short: 'Abu Dhabi' },
]

function shortName(label: string): string {
  return FAMOUS.find(f => f.re.test(label))?.short ?? label.replace(/\s+(international\s+)?(circuit|autodrome|raceway)$/i, '').trim()
}

/** Most recent race: options arrive in round order, so the last one. */
export function latestOption(options: PickOption[]): string {
  return options.length ? options[options.length - 1].value : ''
}

/**
 * Up to `n` chips: well-known circuits that exist in `options`, topped up with the most
 * recent entries when fewer than `n` famous ones are present.
 */
export function pickChips(options: PickOption[], n = 3, suffix = ''): Chip[] {
  const chips: Chip[] = []
  const used = new Set<string>()
  const add = (o: PickOption, short: string) => {
    if (used.has(o.value) || chips.length >= n) return
    used.add(o.value)
    chips.push({ value: o.value, label: suffix ? `${short} ${suffix}` : short })
  }
  for (const f of FAMOUS) {
    const o = options.find(x => f.re.test(x.label))
    if (o) add(o, f.short)
  }
  for (let i = options.length - 1; i >= 0 && chips.length < n; i--) add(options[i], shortName(options[i].label))
  return chips
}

/** Default circuit: first well-known circuit present, else the first option. */
export function defaultCircuit(options: PickOption[]): string {
  for (const f of FAMOUS) {
    const o = options.find(x => f.re.test(x.label))
    if (o) return o.value
  }
  return options[0]?.value ?? ''
}

const TEAMS: Famous[] = [
  { re: /ferrari/i, short: 'Ferrari' },
  { re: /mclaren/i, short: 'McLaren' },
  { re: /red[ _]?bull/i, short: 'Red Bull' },
  { re: /mercedes/i, short: 'Mercedes' },
]

/** Well-known teams present in `options` (matched on value or label), topped up with the first others. */
export function pickTeamChips(options: PickOption[], n = 3, suffix = ''): Chip[] {
  const chips: Chip[] = []
  const add = (o: PickOption, short: string) => {
    if (chips.length < n && !chips.some(c => c.value === o.value)) {
      chips.push({ value: o.value, label: suffix ? `${short} ${suffix}` : short })
    }
  }
  for (const t of TEAMS) {
    const o = options.find(x => t.re.test(x.value) || t.re.test(x.label))
    if (o) add(o, t.short)
  }
  for (const o of options) add(o, o.label.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()))
  return chips
}

/** Default team: the first well-known one present, else the first option. */
export function defaultTeam(options: PickOption[]): string {
  return pickTeamChips(options, 1)[0]?.value ?? ''
}
