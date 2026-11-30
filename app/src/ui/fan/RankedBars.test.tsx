import { describe, it, expect } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import RankedBars, { type BarItem } from './RankedBars'

const item = (id: string, value: number, unranked = false): BarItem => ({ id, label: id, value, valueLabel: `${value}`, unranked })

describe('RankedBars unranked rows', () => {
  it('lists them after the ranked rows, with no rank number, under their own heading', () => {
    render(<RankedBars items={[item('AAA', 1), item('THIN', 0.2, true), item('BBB', 2)]} label="Ranked" unrankedTitle="Too few races to rank" />)
    const ranked = within(screen.getByRole('list', { name: 'Ranked' })).getAllByRole('listitem')
    expect(ranked.map((li) => li.textContent)).toEqual(['1AAA1', '2BBB2'])
    const thin = within(screen.getByRole('list', { name: 'Too few races to rank' })).getAllByRole('listitem')
    expect(thin.map((li) => li.textContent)).toEqual(['THIN0.2'])
  })

  it('keeps them visible while the ranked list is collapsed, and counts only ranked rows in the toggle', () => {
    const rows = [...['A', 'B', 'C'].map((id, i) => item(id, i)), item('THIN', 1, true)]
    render(<RankedBars items={rows} label="Ranked" initial={2} />)
    expect(screen.getByText('THIN')).toBeTruthy()
    expect(screen.queryByText('C')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show all 3' }))
    expect(screen.getByText('C')).toBeTruthy()
  })

  it('shows no empty ranked list when nothing can be ranked', () => {
    render(<RankedBars items={[item('THIN', 1, true)]} label="Ranked" />)
    expect(screen.queryByRole('list', { name: 'Ranked' })).toBeNull()
  })
})
