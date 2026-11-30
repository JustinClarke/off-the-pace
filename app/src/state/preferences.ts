// Typed localStorage wrapper namespaced under 'otp:'; used by ThemeContext and CSV export settings.
const PREFIX = 'otp:'

function get<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw !== null ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function set<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage blocked or full: preferences are per-viewer conveniences, so carry on without persisting.
  }
}

export const preferences = {
  get csvDelimiter(): string { return get('csv-delimiter', ',') },
  set csvDelimiter(v: string) { set('csv-delimiter', v) },

  get hideIntroModal(): boolean { return get('hide-intro', false) },
  set hideIntroModal(v: boolean) { set('hide-intro', v) },

  get sidebarCollapsed(): boolean { return get('sidebar-collapsed', false) },
  set sidebarCollapsed(v: boolean) { set('sidebar-collapsed', v) },

  // Fan / Engineer view. 'fan' is the default; featureModes holds per-route overrides keyed by path.
  get viewMode(): string { return get('view-mode', 'fan') },
  set viewMode(v: string) { set('view-mode', v) },

  get featureModes(): Record<string, string> { return get<Record<string, string>>('feature-modes', {}) },
  set featureModes(v: Record<string, string>) { set('feature-modes', v) },

  // "Your driver": the favourite's 3-letter code, or null when none is set.
  get favouriteDriver(): string | null { return get<string | null>('favourite-driver', null) },
  set favouriteDriver(v: string | null) { set('favourite-driver', v) },

  // Query Lab history: most-recent-first, de-duplicated, capped.
  get queryHistory(): string[] { return get<string[]>('query-history', []) },
  set queryHistory(v: string[]) { set('query-history', v) },
}

const QUERY_HISTORY_CAP = 20

/** Push a query to the front of the history (de-duped, capped). No-op for blanks. */
export function pushQueryHistory(sql: string): void {
  const trimmed = sql.trim()
  if (!trimmed) return
  const next = [trimmed, ...preferences.queryHistory.filter(q => q !== trimmed)].slice(0, QUERY_HISTORY_CAP)
  preferences.queryHistory = next
}
