import { ReactNode } from 'react'
import { favouriteRowClass } from '../favourite'
import { FavouriteMark } from '../FavouriteMark'

export interface RankedTableColumn<T> {
  key: keyof T
  header: string
  /** Custom cell renderer. If omitted, value is stringified. */
  render?: (value: unknown, row: T) => ReactNode
  align?: 'left' | 'right' | 'center'
  /** Highlight the cell based on the row e.g. colour-code deltas */
  cellClass?: (value: unknown, row: T) => string | undefined
}

export interface RankedTableProps<T> {
  rows: T[]
  columns: RankedTableColumn<T>[]
  /** Column key to sort by (descending magnitude, missing values last); omit to preserve input order */
  sortKey?: keyof T
  sortDir?: 'asc' | 'desc'
  /** Max rows to show before a "show all" toggle */
  initialRows?: number
  /** Highlight the row at this index (0-based) */
  pinnedRow?: number
  emptyMessage?: string
  /** Extra class(es) to apply to each row */
  rowClass?: (row: T) => string | undefined
  /** Rows to mark as "your driver": gold tint and edge, a star in the first cell, and always shown even past initialRows. */
  isRowHighlighted?: (row: T) => boolean
}

const ALIGN: Record<string, string> = {
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
}

export default function RankedTable<T extends object>({
  rows,
  columns,
  sortKey,
  sortDir = 'desc',
  initialRows = 20,
  pinnedRow,
  emptyMessage = 'No data',
  rowClass,
  isRowHighlighted,
}: RankedTableProps<T>) {
  const sorted = sortKey
    ? [...rows].sort((a, b) => {
        const av = (a as Record<keyof T, unknown>)[sortKey] as number | null | undefined
        const bv = (b as Record<keyof T, unknown>)[sortKey] as number | null | undefined
        // A missing value goes last in either direction: arithmetic would rank it as 0.
        if (av == null || bv == null) return Number(av == null) - Number(bv == null)
        return sortDir === 'desc' ? bv-av : av-bv
      })
    : rows

  const head = sorted.slice(0, initialRows)
  // A highlighted row past the cut-off is still shown (after the visible rows), so the favourite is never hidden.
  const pinned = isRowHighlighted ? sorted.slice(initialRows).filter(isRowHighlighted) : []
  const visible = [...head, ...pinned]
  const hidden = sorted.length-visible.length

  if (!rows.length) {
    return <p className="text-sm text-muted py-4">{emptyMessage}</p>
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-border">
            {columns.map(col => (
              <th
                key={String(col.key)}
                className={`py-2 px-3 text-xs font-medium text-muted ${ALIGN[col.align ?? 'left']}`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visible.map((row, i) => (
            <tr
              key={i}
              className={`border-b border-border/50 transition-colors ${
                i === pinnedRow
                  ? 'bg-accent/10'
                  : 'hover:bg-surface'
              } ${rowClass ? (rowClass(row) ?? '') : ''} ${favouriteRowClass(!!isRowHighlighted?.(row))}`}
              data-favourite={isRowHighlighted?.(row) ? 'true' : undefined}
            >
              {columns.map((col, ci) => {
                const val = (row as Record<keyof T, unknown>)[col.key]
                const extra = col.cellClass ? col.cellClass(val, row) : undefined
                return (
                  <td
                    key={String(col.key)}
                    className={`py-2 px-3 font-mono ${ALIGN[col.align ?? 'left']} ${extra ?? ''}`}
                  >
                    {ci === 0 && <FavouriteMark show={!!isRowHighlighted?.(row)} className="mr-1.5 align-[-1px]" />}
                    {col.render ? col.render(val, row) : String(val ?? '')}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {hidden > 0 && (
        <p className="text-xs text-muted/60 mt-2 px-3">
          + {hidden} more rows (export CSV for full data)
        </p>
      )}
    </div>
  )
}
