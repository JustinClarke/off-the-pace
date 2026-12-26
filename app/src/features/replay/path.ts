/** The replay pages load their own static files: no DuckDB, no season filter, no published-table export date. */
export function isReplayPath(pathname: string): boolean {
  return pathname === '/races' || pathname.startsWith('/races/')
}
