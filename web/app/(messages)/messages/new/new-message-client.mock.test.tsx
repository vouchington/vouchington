import { ApiError } from '@vouchington/api-client'
import { mockOnError } from '@/test-helpers/app/messages/message-clients.mock-support'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetActiveParticipants = vi.hoisted(() => vi.fn<VitestLooseMock>())
const { mockCreateDirectConversation, mockSendDirectMessage, mockPrependConversation } = vi.hoisted(
  () => ({
    mockCreateDirectConversation: vi.fn<VitestLooseMock>(),
    mockSendDirectMessage: vi.fn<VitestLooseMock>(),
    mockPrependConversation: vi.fn<VitestLooseMock>(),
  }),
)

const mockNav = createNavMock()

vi.mock(import('@/lib/api/client/messages'), () => ({
  getActiveParticipants: mockGetActiveParticipants,
  createDirectConversation: mockCreateDirectConversation,
  sendDirectMessage: mockSendDirectMessage,
}))

vi.mock(
  import('@/lib/messages-sidebar-context'),
  () =>
    ({
      useOptionalMessagesSidebar: () => ({ prependConversation: mockPrependConversation }),
    }) as unknown as typeof import('@/lib/messages-sidebar-context'),
)

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(
  import('@/components/messages/recipient-picker'),
  () =>
    ({
      RecipientPicker: ({
        recipients,
        onAdd,
        disabled,
      }: {
        recipients: { username?: string }[]
        onAdd: (u: { id: string; username?: string; roles: string[] }) => void
        disabled?: boolean
        [k: string]: unknown
      }) => (
        <>
          {recipients.map(r => (
            <span key={r.username}>{r.username}</span>
          ))}
          <button
            type='button'
            data-testid='add-recipient'
            disabled={disabled}
            onClick={() => onAdd({ id: 'u-2', username: 'alice', roles: [] })}
          >
            Add
          </button>
          <button
            type='button'
            data-testid='add-second-recipient'
            disabled={disabled}
            onClick={() => onAdd({ id: 'u-3', username: 'bob', roles: [] })}
          >
            Add another
          </button>
        </>
      ),
    }) as unknown as typeof import('@/components/messages/recipient-picker'),
)

vi.mock(import('@/components/shared/page-header'), () => ({
  PageHeader: () => <header />,
}))

import { NewMessageClient } from './new-message-client'

describe('NewMessageClient', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockNav.reset()
  })

  it('renders the new-message-form', () => {
    const { container } = render(<NewMessageClient currentUserId='u-1' />)
    expect(container.querySelector('[data-pw="new-message-form"]')).not.toBeNull()
  })

  it('associates the Message label with the textarea', () => {
    const { container } = render(<NewMessageClient currentUserId='u-1' />)
    const label = container.querySelector('label') as HTMLLabelElement
    expect(label.htmlFor).toBe('new-message-body-input')
    expect(container.querySelector('textarea')?.id).toBe('new-message-body-input')
  })

  it('disables submit when no recipients (initial state)', () => {
    const { container } = render(<NewMessageClient currentUserId='u-1' />)
    const submit = container.querySelector(
      '[data-pw="new-message-submit-button"]',
    ) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
  })

  it('calls createDirectConversation and sendDirectMessage and navigates on submit', async () => {
    mockCreateDirectConversation.mockResolvedValueOnce({
      conversation: {
        id: 'conv-new',
        channel_type: 'direct_message',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    })
    mockSendDirectMessage.mockResolvedValueOnce({})

    const { container } = render(<NewMessageClient currentUserId='u-1' />)

    fireEvent.click(screen.getByTestId('add-recipient'))

    const textarea = container.querySelector(
      '[data-pw="new-message-body-input"]',
    ) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'Hello group!' } })

    const form = container.querySelector('[data-pw="new-message-form"]') as HTMLFormElement
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockCreateDirectConversation).toHaveBeenCalledWith(['u-2'], expect.any(String))
      expect(mockSendDirectMessage).toHaveBeenCalledWith(
        'conv-new',
        'Hello group!',
        expect.any(String),
        ['u-2'],
      )
      expect(mockPrependConversation).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'conv-new' }),
      )
      expect(mockNav.push).toHaveBeenCalledWith('/messages/conv-new')
    })
  })

  it('calls onError when handleSubmit throws', async () => {
    const err = new Error('create failed')
    mockCreateDirectConversation.mockRejectedValueOnce(err)

    const { container } = render(<NewMessageClient currentUserId='u-1' />)

    fireEvent.click(screen.getByTestId('add-recipient'))

    const textarea = container.querySelector(
      '[data-pw="new-message-body-input"]',
    ) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'Hello!' } })

    fireEvent.submit(container.querySelector('[data-pw="new-message-form"]') as HTMLFormElement)

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(err, { fallback: 'Failed to create conversation' })
    })
  })

  it('reuses the created conversation when the message is sent again after a failure', async () => {
    const err = new Error('send failed')
    mockCreateDirectConversation.mockResolvedValue({ conversation: { id: 'conv-new' } })
    mockSendDirectMessage.mockRejectedValueOnce(err).mockResolvedValueOnce({})

    const { container } = render(<NewMessageClient currentUserId='u-1' />)
    fireEvent.click(screen.getByTestId('add-recipient'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Message body' }), {
      target: { value: 'Hello!' },
    })
    const form = container.querySelector('[data-pw="new-message-form"]') as HTMLFormElement
    fireEvent.submit(form)
    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(err, { fallback: 'Failed to send message' })
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())

    fireEvent.submit(form)
    await waitFor(() => expect(mockNav.push).toHaveBeenCalledWith('/messages/conv-new'))
    expect(mockCreateDirectConversation).toHaveBeenCalledTimes(1)
    expect(mockSendDirectMessage).toHaveBeenCalledTimes(2)
  })

  it('shows changed recipients before retrying the same created conversation', async () => {
    mockCreateDirectConversation.mockResolvedValueOnce({ conversation: { id: 'changed' } })
    mockGetActiveParticipants.mockResolvedValueOnce([
      { user_id: 'u-1', username: 'me' },
      { user_id: 'u-3', username: 'bob' },
    ])
    const conflict = new ApiError('Recipients changed', 412)
    mockSendDirectMessage.mockRejectedValueOnce(conflict).mockResolvedValueOnce({})
    render(<NewMessageClient currentUserId='u-1' />)
    fireEvent.click(screen.getByTestId('add-recipient'))
    const input = screen.getByRole('textbox', { name: 'Message body' })
    fireEvent.change(input, { target: { value: 'First message' } })
    const send = screen.getByRole('button', { name: 'Send' })
    fireEvent.click(send)
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(conflict, {
        fallback: 'The recipients changed. Review the list before sending again.',
        useServerMessage: false,
      }),
    )
    expect(input).toHaveValue('First message')
    expect(screen.getByText('bob')).toBeVisible()
    expect(screen.queryByText('alice')).toBeNull()
    expect(mockNav.push).not.toHaveBeenCalled()
    fireEvent.click(send)
    await waitFor(() => expect(mockNav.push).toHaveBeenCalledWith('/messages/changed'))
    expect(mockCreateDirectConversation).toHaveBeenCalledTimes(1)
    expect(mockSendDirectMessage).toHaveBeenLastCalledWith(
      'changed',
      'First message',
      expect.any(String),
      ['u-3'],
    )
  })

  it('keeps the original group and draft when refreshing the audience fails', async () => {
    mockCreateDirectConversation.mockResolvedValueOnce({ conversation: { id: 'original' } })
    mockSendDirectMessage
      .mockRejectedValueOnce(new ApiError('Conflict', 412))
      .mockResolvedValueOnce({})
    const failure = new Error('Unable to read roster')
    mockGetActiveParticipants.mockRejectedValueOnce(failure)
    render(<NewMessageClient currentUserId='u-1' />)
    fireEvent.click(screen.getByTestId('add-recipient'))
    const input = screen.getByRole('textbox', { name: 'Message body' })
    fireEvent.change(input, { target: { value: 'First message' } })
    const send = screen.getByRole('button', { name: 'Send' })
    fireEvent.click(send)
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(
        failure,
        expect.objectContaining({ useServerMessage: false }),
      ),
    )
    expect(input).toHaveValue('First message')
    fireEvent.click(send)
    await waitFor(() => expect(mockNav.push).toHaveBeenCalledWith('/messages/original'))
    expect(mockCreateDirectConversation).toHaveBeenCalledTimes(1)
  })

  it('creates a new conversation when the recipients change after a failed send', async () => {
    mockCreateDirectConversation
      .mockResolvedValueOnce({ conversation: { id: 'conv-first' } })
      .mockResolvedValueOnce({ conversation: { id: 'conv-second' } })
    mockSendDirectMessage.mockRejectedValueOnce(new Error('send failed')).mockResolvedValueOnce({})

    const { container } = render(<NewMessageClient currentUserId='u-1' />)
    fireEvent.click(screen.getByTestId('add-recipient'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Message body' }), {
      target: { value: 'Hello!' },
    })
    const form = container.querySelector('[data-pw="new-message-form"]') as HTMLFormElement
    fireEvent.submit(form)
    await waitFor(() =>
      expect(mockSendDirectMessage).toHaveBeenCalledWith(
        'conv-first',
        'Hello!',
        expect.any(String),
        ['u-2'],
      ),
    )
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())

    fireEvent.click(screen.getByTestId('add-second-recipient'))
    fireEvent.submit(form)
    await waitFor(() => expect(mockNav.push).toHaveBeenCalledWith('/messages/conv-second'))
    expect(mockCreateDirectConversation).toHaveBeenLastCalledWith(
      ['u-2', 'u-3'],
      expect.any(String),
    )
    expect(mockSendDirectMessage).toHaveBeenLastCalledWith(
      'conv-second',
      'Hello!',
      expect.any(String),
      ['u-2', 'u-3'],
    )
  })
})
