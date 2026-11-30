import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import ChatDrawer, { SAMPLE_QUESTIONS, type ChatApi } from './ChatDrawer'
import AssistantLauncher from './AssistantLauncher'
import { openAssistant } from './openAssistant'
import type { Turn } from './useChat'
import { WITHHELD_ANSWER } from '../core/support'

function chatOf(turns: Turn[] = [], over: Partial<ChatApi> = {}): ChatApi {
  return { turns, busy: false, send: vi.fn(), clear: vi.fn(), ...over }
}

function Host({ chat }: { chat: ChatApi }) {
  const [open, setOpen] = useState(false)
  return (
    <MemoryRouter>
      <button onClick={() => setOpen(true)}>Ask</button>
      <button>other</button>
      <ChatDrawer open={open} onClose={() => setOpen(false)} chat={chat} />
    </MemoryRouter>
  )
}

describe('ChatDrawer', () => {
  it('renders nothing when closed', () => {
    render(<Host chat={chatOf()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens as a named modal dialog with a labelled field, focus on the field', async () => {
    const user = userEvent.setup()
    render(<Host chat={chatOf()} />)
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    const dlg = screen.getByRole('dialog', { name: 'Ask the assistant' })
    expect(dlg.getAttribute('aria-modal')).toBe('true')
    const field = screen.getByLabelText('Your question')
    expect(document.activeElement).toBe(field)
    expect(screen.getByRole('log', { name: 'Conversation' }).getAttribute('aria-live')).toBe('polite')
  })

  it('Escape closes and focus returns to the opener', async () => {
    const user = userEvent.setup()
    render(<Host chat={chatOf()} />)
    const opener = screen.getByRole('button', { name: 'Ask' })
    await user.click(opener)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('traps Tab inside the dialog', async () => {
    const user = userEvent.setup()
    render(<Host chat={chatOf()} />)
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    const dlg = screen.getByRole('dialog')
    for (let i = 0; i < 12; i++) {
      await user.tab()
      expect(dlg.contains(document.activeElement)).toBe(true)
    }
    for (let i = 0; i < 6; i++) {
      await user.tab({ shift: true })
      expect(dlg.contains(document.activeElement)).toBe(true)
    }
  })

  it('sends the typed question on submit and on Enter, not on Shift+Enter', async () => {
    const user = userEvent.setup()
    const chat = chatOf()
    render(<Host chat={chat} />)
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    const field = screen.getByLabelText('Your question')
    await user.type(field, 'who won?')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    expect(chat.send).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(chat.send).toHaveBeenCalledTimes(1)
    expect((chat.send as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain('who won?')
  })

  it('shows step progress while pending and each failure message with its action', async () => {
    const user = userEvent.setup()
    const turns: Turn[] = [
      { id: 1, question: 'q1', status: 'pending', steps: ['Reading the question...', 'Looking up cards...'] },
      { id: 2, question: 'q2', status: 'error', steps: [], error: { kind: 'updated', text: 'The app was updated. Reload to keep asking.' } },
      { id: 3, question: 'q3', status: 'error', steps: [], error: { kind: 'paused', text: 'Answers are paused for today. The rest of the app is unaffected.' } },
    ]
    render(<Host chat={chatOf(turns)} />)
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByTestId('step-progress').textContent).toBe('Looking up cards...')
    expect(screen.getByTestId('error-updated')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
    expect(screen.getByTestId('error-paused').textContent).toContain('paused for today')
    // navigation outside the dialog is untouched
    expect(screen.getByRole('button', { name: 'other' })).toBeTruthy()
  })

  it('a withheld answer is one plain message with a way to try again, and none of the draft is on the page', () => {
    const draft = 'Verstappen ran a three-stop race on medium tyres.'
    const turn = {
      id: 1,
      question: 'what was the strategy?',
      status: 'done',
      steps: [],
      result: { answer: WITHHELD_ANSWER, withheld: { reasons: ['claims_without_data'] } },
      sources: { cards: [], priorCards: [], results: [], texts: [draft], entities: [] },
    } as unknown as Turn
    const chat = chatOf([turn])
    render(<Host chat={chat} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    const box = screen.getByTestId('withheld-answer')
    expect(box.querySelectorAll('p')).toHaveLength(1)
    expect(box.querySelector('p')!.textContent).toBe(WITHHELD_ANSWER)
    // Text, attributes and screen-reader names: the whole document.
    expect(document.body.innerHTML).not.toMatch(/three-stop|medium tyres/)
    expect(screen.queryByTestId('answer-text')).toBeNull()
    expect(screen.queryByTestId('struck-number')).toBeNull()
    expect(screen.queryByTestId('sources')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(chat.send).toHaveBeenCalledWith('what was the strategy?')
  })

  it('the close button closes it', () => {
    render(<Host chat={chatOf()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close the assistant' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('uses a slide animation that is switched off for reduced motion', () => {
    render(<Host chat={chatOf()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByRole('dialog').className).toContain('motion-reduce:animate-none')
  })

  it('shows the subtitle and the key to the number marks in the empty state', () => {
    render(<Host chat={chatOf()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByText(/Answers from 2018.2025 race data/)).toBeTruthy()
    expect(screen.getByText('What the marks on numbers mean')).toBeTruthy()
    expect([...screen.getByTestId('empty-state').querySelectorAll('dt')].map((d) => d.textContent?.replace(/(est\.|calc\.| \u2014)$/, ''))).toEqual(['measured', 'calculated', 'estimate', 'unavailable'])
    expect(screen.queryByText('modelled')).toBeNull()
  })

  it('a sample question button fills the input without sending', () => {
    const chat = chatOf()
    render(<Host chat={chat} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.click(screen.getByRole('button', { name: SAMPLE_QUESTIONS[1] }))
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe(SAMPLE_QUESTIONS[1])
    expect(chat.send).not.toHaveBeenCalled()
  })

  it('a prefill prop fills the input', () => {
    render(<ChatDrawer open onClose={() => {}} chat={chatOf()} prefill={{ text: 'hello?', nonce: 1 }} />)
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe('hello?')
  })
})

describe('AssistantLauncher open event', () => {
  it('opens the drawer and prefills the question without sending; removes the listener on unmount', () => {
    const { unmount } = render(
      <MemoryRouter>
        <AssistantLauncher />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => openAssistant('Who won in 2023?'))
    expect(screen.getByRole('dialog', { name: 'Ask the assistant' })).toBeTruthy()
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe('Who won in 2023?')
    unmount()
    act(() => openAssistant('again'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens with an empty input when no question is given', () => {
    render(
      <MemoryRouter>
        <AssistantLauncher />
      </MemoryRouter>,
    )
    act(() => openAssistant())
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe('')
  })

  it('the launcher button reads "Ask the data"', () => {
    render(
      <MemoryRouter>
        <AssistantLauncher />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: 'Ask the data' })).toBeTruthy()
  })
})
