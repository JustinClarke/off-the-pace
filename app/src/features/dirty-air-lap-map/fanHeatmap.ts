// Heatmap cells for the Fan lap map. Same grid as the Engineer transform (rows = drivers, most dirty-air laps first;
// columns = laps), with colours that read on both themes: clean air is a visible grey, the DRS train is yellow so it
// cannot be mistaken for the orange of dirty air, and a lap with no reading is left blank. Pure.
import type { HeatmapCell } from '../../ui/charts'
import type { LapAirStateRow } from './queries'
import { airByDriver, type DriverAir } from './fanTakeaway'

export const FAN_AIR = {
  free_air: { label: 'Clean air', color: 'rgb(var(--color-text) / 0.16)', meaning: 'no car close enough ahead to matter' },
  dirty_air: { label: 'Dirty air', color: 'rgb(234,88,12)', meaning: 'following another car closely, with less grip' },
  tow_zone: { label: 'Slipstream', color: 'rgb(22,163,74)', meaning: 'close behind on a straight, getting a tow' },
  drs_train: { label: 'DRS queue', color: 'rgb(250,204,21)', meaning: 'close behind on a straight with the overtaking flap open' },
} as const

export type AirState = keyof typeof FAN_AIR

export const airLabel = (state: string | null | undefined): string =>
  state == null ? 'No reading' : FAN_AIR[state as AirState]?.label ?? state

export interface FanLapGrid {
  drivers: DriverAir[]
  laps: number[]
  cells: HeatmapCell[]
  /** The row behind each drawn cell, keyed "driverIndex,lapIndex". */
  at: Map<string, LapAirStateRow>
}

export function fanLapGrid(rows: readonly LapAirStateRow[]): FanLapGrid {
  const drivers = airByDriver(rows)
  const laps = [...new Set(rows.map((r) => r.lap_number))].sort((a, b) => a - b)
  const x = new Map(laps.map((l, i) => [l, i]))
  const y = new Map(drivers.map((d, i) => [d.driver_id, i]))
  const cells: HeatmapCell[] = []
  const at = new Map<string, LapAirStateRow>()
  for (const r of rows) {
    const col = x.get(r.lap_number)
    const row = y.get(r.driver_id)
    if (col === undefined || row === undefined) continue
    at.set(`${row},${col}`, r)
    const state = r.air_state_dominant == null ? undefined : FAN_AIR[r.air_state_dominant as AirState]
    if (!state) continue
    cells.push({ x: col, y: row, value: r.dirty_air_thermal_load_surface ?? 0, color: state.color })
  }
  return { drivers, laps, cells, at }
}
