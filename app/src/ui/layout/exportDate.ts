/** The manifest's export time as a UTC date, or null when it gives none. */
export function exportDate(generatedAt: string | undefined): string | null {
  if (!generatedAt) return null
  const d = new Date(generatedAt)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
