import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_INPUT } from '../../input'
import type { InputSource } from '../../core/types'
import { Tester, useTester } from '../Tester'
import { useMenu } from '../useMenu'
import { hands } from './fakes'

vi.mock('../../input/PadTester', () => ({ default: () => <p>panel</p> }))

function Page({ input, back, click }: { input: InputSource; back: () => void; click: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const t = useTester()
  useMenu(root, input, { back }, !t.open)
  return (
    <div ref={root}>
      <button data-nav data-first onClick={click}>Drive</button>
      <button data-nav onClick={t.show}>Test</button>
      {t.open && <Tester input={input} settings={DEFAULT_INPUT} onClose={t.close} />}
    </div>
  )
}
const frames = (ms = 60) => act(() => new Promise<void>((r) => setTimeout(r, ms)))

describe('controller test over a menu', () => {
  afterEach(() => vi.restoreAllMocks())
  it('nothing pressed in it reaches the menu, and closing puts the focus back', async () => {
    const h = hands()
    const back = vi.fn()
    const click = vi.fn()
    const v = render(<Page input={h.input} back={back} click={click} />)
    await frames()
    v.getByText('Test').focus()
    h.press('confirm')
    await frames()
    expect(v.queryByRole('dialog')).not.toBeNull()
    h.press('confirm', 'back', 'up', 'restart', 'confirm')
    await frames()
    expect(v.queryByRole('dialog')).not.toBeNull()
    h.press('confirm', 'back', 'pause', 'confirm')
    await frames()
    expect(v.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(v.getByText('Test'))
    expect(back).not.toHaveBeenCalled()
    expect(click).not.toHaveBeenCalled()
    h.press('back')
    await frames()
    expect(back).toHaveBeenCalledTimes(1)
  })
})
