import { describe, it, expect } from 'vitest'
import { leanLabel, leans, oneWeekendDrivers, qualiRaceTakeaway, type Lean } from './fanTakeaway'
import type { QualiRacePoint } from './transform'

const point = (driver_id: string, delta_s: number, n_races = 20): QualiRacePoint => ({
  driver_id, quali_skill_s: -0.8, race_skill_s: -0.8 + delta_s, delta_s, n_races, specialist: 'balanced',
})
const lean = (driver_id: string, sunday_s: number, weekends = 20): Lean => ({ driver_id, sunday_s, weekends })
const name = (c: string) => `Name ${c}`
const say = (rows: Lean[]) => qualiRaceTakeaway(rows, 0.3, 2025, name)

describe('leans', () => {
  it('empty', () => {
    expect(leans([])).toEqual([])
  })

  it('compares with the median, and a lower race-minus-qualifying gap leans to Sunday (all raw values negative)', () => {
    const out = leans([point('SAT', -0.6), point('MID', -0.9), point('SUN', -1.1)])
    expect(out.map((r) => r.driver_id)).toEqual(['SUN', 'MID', 'SAT'])
    expect(out[0].sunday_s).toBeCloseTo(0.2)
    expect(out[1].sunday_s).toBeCloseTo(0)
    expect(out[2].sunday_s).toBeCloseTo(-0.3)
  })

  it('leaves drivers under the weekend minimum out of the typical value', () => {
    const out = leans([point('AAA', -0.8), point('BBB', -1.0), point('THN', 5, 1)])
    expect(out.find((r) => r.driver_id === 'AAA')!.sunday_s).toBeCloseTo(-0.1)
  })
})

describe('leanLabel', () => {
  it('words the direction', () => {
    expect(leanLabel(0.19)).toBe('0.19s to Sunday')
    expect(leanLabel(-0.2)).toBe('0.20s to Saturday')
    expect(leanLabel(0.001)).toBe('typical')
  })
})

describe('qualiRaceTakeaway', () => {
  it('empty', () => {
    expect(say([]).headline).toMatch(/no drivers to compare/i)
  })

  it('thin: nobody has enough weekends', () => {
    const t = say([lean('AAA', 0.4, 2), lean('BBB', -0.4, 1)])
    expect(t.thin).toBe(true)
    expect(t.headline).toMatch(/No driver has enough 2025 weekends/)
  })

  it('single eligible driver', () => {
    const t = say([lean('AAA', 0.1), lean('BBB', -0.4, 2)])
    expect(t.thin).toBe(true)
    expect(t.headline).toContain('Only Name AAA')
  })

  it('clear leans below the specialist line', () => {
    const t = say([lean('SUN', 0.19), lean('MID', 0), lean('SAT', -0.2)])
    expect(t.headline).toBe('Name SUN gains the most on Sunday; Name SAT leans most to Saturday.')
    expect(t.detail).toContain('about 0.19s a lap towards Sunday')
    expect(t.detail).toContain('leans rather than clear specialisms')
    expect(t.detail).toContain('20 weekends for Name SUN')
  })

  it('calls a Saturday specialist only beyond the page threshold', () => {
    const t = say([lean('SUN', 0.4), lean('MID', 0), lean('SAT', -0.5)])
    expect(t.headline).toBe('Name SUN gains the most on Sunday; Name SAT is the Saturday specialist.')
    expect(t.detail).not.toContain('leans rather than')
  })

  it('tie names everyone level', () => {
    const t = say([lean('SUN', 0.19), lean('MID', 0), lean('VER', -0.198), lean('DOO', -0.192, 6)])
    expect(t.headline).toBe('Name SUN gains the most on Sunday; Name VER and Name DOO lean most to Saturday.')
  })

  it('a thin row cannot lead', () => {
    const t = say([lean('THN', 0.9, 2), lean('SUN', 0.2), lean('SAT', -0.2)])
    expect(t.headline).toMatch(/^Name SUN gains/)
  })

  it('level field', () => {
    expect(say([lean('AAA', 0.002), lean('BBB', -0.002)]).headline).toMatch(/Too close to call/)
  })

  it('one side with nobody beyond typical', () => {
    const t = say([lean('AAA', 0), lean('BBB', 0), lean('SAT', -0.5)])
    expect(t.headline).toBe('Nobody leans to Sunday more than the typical driver; Name SAT is the Saturday specialist.')
  })
})

describe('one extreme weekend', () => {
  const run = (driver_id: string, values: number[]) => values.map((delta_s) => ({ driver_id, delta_s }))

  it('finds the driver whose average hangs on a single weekend', () => {
    const rows = [...run('OUT', [-1, -1, -1, 30, -1, -1]), ...run('OK', [-1.2, -0.9, -1.1, -0.8, -1, -1])]
    expect([...oneWeekendDrivers(rows, 0.3)]).toEqual(['OUT'])
  })

  it('never names that driver, and says why', () => {
    const t = say([{ ...lean('OUT', -2.02), oneOff: true }, lean('SUN', 0.23), lean('SAT', -0.4)])
    expect(t.headline).toBe('Name SUN gains the most on Sunday; Name SAT is the Saturday specialist.')
    expect(t.detail).toContain('Not named, because one extreme weekend decides the figure: Name OUT.')
  })
})

