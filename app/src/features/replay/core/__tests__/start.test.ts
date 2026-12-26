import { describe, expect, it } from 'vitest'
import type { Moment } from '../types'
import { startOf } from '../start'

const at = (title: string, t = 0) => ({ kind: 'start', title, t }) as Moment

describe('startOf', () => {
  it('says lights out only when the data does', () => {
    expect(startOf({ moments: [at('Lights out'), at('Gasly is up 3 places on lap 1', 105)] }).kind).toBe('lights')
    expect(startOf({ moments: [at('The cars leave the pit lane')] }).kind).toBe('pit-lane')
    expect(startOf({ moments: [at('The race starts')] }).kind).toBe('unknown')
  })
  it('claims nothing when there is no start moment, or an owner note has replaced it', () => {
    expect(startOf({ moments: [] }).title).toBe('The race starts')
    expect(startOf({ moments: [at('Lights out', 90)] }).kind).toBe('unknown')
    expect(startOf({ moments: [at('A messy getaway')] }).kind).toBe('unknown')
  })
})

it('does not speak of a grid when the cars wait in the pit lane', () => {
  expect(startOf({ moments: [at('Lights out')] }).waiting).toBe('On the grid')
  expect(startOf({ moments: [at('The cars leave the pit lane')] })).toMatchObject({ waiting: 'Before the start', place: 'Start' })
})
