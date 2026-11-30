import { describe, it, expect } from 'vitest'
import { pickChips, latestOption, defaultCircuit } from './tryOptions'

const races = [
  { value: '2024_1', label: 'Bahrain International Circuit' },
  { value: '2024_8', label: 'Circuit de Monaco' },
  { value: '2024_12', label: 'Silverstone Circuit' },
  { value: '2024_24', label: 'Yas Marina Circuit' },
]

describe('tryChips', () => {
  it('latestOption is the last round', () => expect(latestOption(races)).toBe('2024_24'))
  it('latestOption is empty with no options', () => expect(latestOption([])).toBe(''))
  it('chips come only from the options', () => {
    const chips = pickChips(races, 3, '2024')
    expect(chips.map(c => c.label)).toEqual(['Monaco 2024', 'Silverstone 2024', 'Abu Dhabi 2024'])
    for (const c of chips) expect(races.some(r => r.value === c.value)).toBe(true)
  })
  it('tops up with recent races when few famous circuits exist', () => {
    expect(pickChips([races[0]], 3)).toHaveLength(1)
    expect(pickChips([{ value: 'a', label: 'Foo Circuit' }, { value: 'b', label: 'Bar Circuit' }], 3).map(c => c.label)).toEqual(['Bar', 'Foo'])
  })
  it('defaultCircuit prefers a famous one, else first', () => {
    expect(defaultCircuit(races)).toBe('2024_8')
    expect(defaultCircuit([{ value: 'x', label: 'Zzz' }])).toBe('x')
    expect(defaultCircuit([])).toBe('')
  })
})
