// Fan names and colours for tyre compounds, shared by the tyre Fan views. The published hard colour is near white
// and disappears on the light theme, so Fan view uses mid-tone fills that read on both themes.

const COLORS: Record<string, string> = {
  SOFT: '#e8002d',
  MEDIUM: '#eab308',
  HARD: '#94a3b8',
  SUPERSOFT: '#be123c',
  ULTRASOFT: '#9b59b6',
  HYPERSOFT: '#ec4899',
  INTERMEDIATE: '#22c55e',
  WET: '#2563eb',
}

export function fanCompoundColor(compound: string | null | undefined): string {
  return COLORS[(compound ?? '').toUpperCase()] ?? '#a1a1aa'
}

/** "MEDIUM" -> "Medium"; a missing compound reads "Unrecorded". */
export function compoundName(compound: string | null | undefined): string {
  if (!compound) return 'Unrecorded'
  return compound.charAt(0).toUpperCase() + compound.slice(1).toLowerCase()
}
