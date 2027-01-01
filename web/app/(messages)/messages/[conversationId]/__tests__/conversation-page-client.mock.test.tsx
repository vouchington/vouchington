import '@/test-helpers/next-navigation.mock-support'
import { mockOnError } from '@/test-helpers/app/messages/message-clients.mock-support'

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSendDirectMessage, mockGetDirectMessageThreadClient } = vi.hoisted(() => ({
  mockSendDirectMessage: vi.fn<VitestLooseMock>(),
  mockGetDirectMessageThreadClient: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/messages'), () => ({
  sendDirectMessage: mockSendDirectMessage,
  getDirectMessageThreadClient: mockGetDirectMessageThreadClient,
}))

vi.mock(import('@/components/shared/time-ago'), () => ({
  TimeAgo: () => <time>now</time>,
}))

import { DirectMessagePageClient } from '../conversation-page-client'
import type { DirectMessage } from '@/types/messages'

const recipient = {
  id: 'p-2',
  conversation_id: 'conv-1',
  user_id: 'user-2',
  role: 'member',
  created_at: '2026-01-01T00:00:00Z',
  username: 'alice',
} as const

function makeMessage(id: string, text: string): DirectMessage {
  return {
    id,
    conversation_id: 'conv-1',
    body_text: text,
    created_by_id: 'user-1',
    created_at: '2026-01-01T00:00:00Z',
  }
}

describe('DirectMessagePageClient', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('renders empty state and thread container', () => {
    const { container } = render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        initialParticipants={[]}
        isOwner={false}
        initialParticipantAddPolicy='owner_only'
      />,
    )
    expect(screen.getByText('No messages yet. Send the first one!')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="dm-thread-messages"]')).not.toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Conversation' })).toBeInTheDocument()
  })

  it('renders participant names in the h1 heading when other participants exist', () => {
    render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        initialParticipants={[
          {
            id: 'p-1',
            conversation_id: 'conv-1',
            user_id: 'user-1',
            role: 'owner',
            created_at: '2026-01-01T00:00:00Z',
            username: 'me',
            profile_image_id: null,
          },
          {
            id: 'p-2',
            conversation_id: 'conv-1',
            user_id: 'user-2',
            role: 'member',
            created_at: '2026-01-01T00:00:00Z',
            username: 'alice',
            profile_image_id: null,
          },
        ]}
        isOwner
        initialParticipantAddPolicy='owner_only'
      />,
    )
    expect(screen.getByRole('heading', { level: 1, name: '@alice' })).toBeInTheDocument()
  })

  it('renders messages with sender labels', () => {
    render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[makeMessage('msg-1', 'Hello world')]}
        initialHasMore={false}
        initialEndCursor={null}
        initialParticipants={[]}
        isOwner={false}
        initialParticipantAddPolicy='owner_only'
      />,
    )
    expect(screen.getByText('Hello world')).toBeInTheDocument()
    expect(screen.getByText('You')).toBeInTheDocument()
  })

  it('renders compose input and send button', () => {
    render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        initialParticipants={[]}
        isOwner={false}
        initialParticipantAddPolicy='owner_only'
      />,
    )
    expect(screen.getByRole('textbox', { name: 'Direct message' })).toHaveAttribute(
      'data-pw',
      'dm-compose-input',
    )
    expect(screen.getByRole('button', { name: 'Send' })).toHaveAttribute(
      'data-pw',
      'dm-send-button',
    )
  })

  it('retries a failed refresh without repeating the confirmed send', async () => {
    mockOnError.mockReturnValueOnce('Could not load the latest messages.')
    mockGetDirectMessageThreadClient.mockRejectedValueOnce(new Error('Offline'))
    mockGetDirectMessageThreadClient.mockResolvedValueOnce({
      results: [makeMessage('incoming', 'Answer'), makeMessage('new-msg', 'Reply')],
      page_info: { has_next_page: false, end_cursor: null },
    })
    mockSendDirectMessage.mockResolvedValueOnce({
      message: {
        id: 'new-msg',
        conversation_id: 'conv-1',
        body_text: 'Reply',
        created_at: '2026-01-01T00:00:00Z',
      },
    })

    render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        initialParticipants={[recipient]}
        isOwner={false}
        initialParticipantAddPolicy='owner_only'
      />,
    )

    const textarea = screen.getByRole('textbox', { name: 'Direct message' })
    fireEvent.change(textarea, { target: { value: 'Hello!' } })

    const form = textarea.closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockSendDirectMessage).toHaveBeenCalledWith('conv-1', 'Hello!', expect.any(String), [
        recipient.user_id,
      ])
    })
    expect(textarea).toHaveFocus()
    await waitFor(() => expect(textarea).not.toHaveAttribute('readonly'))
    expect(textarea).toHaveValue('')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load the latest messages.',
    )
    expect(screen.getByText('Reply')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Answer')).toBeVisible()
    expect(mockSendDirectMessage).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByText('Reply')).toHaveLength(1)
  })

  it('shows load more button when initialHasMore is true', () => {
    const { container } = render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[makeMessage('msg-1', 'Hi')]}
        initialHasMore
        initialEndCursor='cursor-1'
        initialParticipants={[]}
        isOwner={false}
        initialParticipantAddPolicy='owner_only'
      />,
    )
    expect(container.querySelector('[data-pw="paginated-list-footer-load-more"]')).not.toBeNull()
  })

  it('calls getDirectMessageThreadClient on load more click', async () => {
    mockGetDirectMessageThreadClient.mockResolvedValueOnce({
      results: [makeMessage('older', 'Older message')],
      page_info: { has_next_page: false, end_cursor: null },
    })

    const { container } = render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[makeMessage('msg-1', 'Hi')]}
        initialHasMore
        initialEndCursor='cursor-1'
        initialParticipants={[]}
        isOwner={false}
        initialParticipantAddPolicy='owner_only'
      />,
    )

    const btn = container.querySelector(
      '[data-pw="paginated-list-footer-load-more"]',
    ) as HTMLButtonElement
    fireEvent.click(btn)

    await waitFor(() => {
      expect(mockGetDirectMessageThreadClient).toHaveBeenCalledWith('conv-1', {
        after: 'cursor-1',
      })
    })
  })

  it('calls onError when getDirectMessageThreadClient fails', async () => {
    const err = new Error('load error')
    mockGetDirectMessageThreadClient.mockRejectedValueOnce(err)

    const { container } = render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[makeMessage('msg-1', 'Hi')]}
        initialHasMore
        initialEndCursor='cursor-1'
        initialParticipants={[]}
        isOwner={false}
        initialParticipantAddPolicy='owner_only'
      />,
    )

    const btn = container.querySelector(
      '[data-pw="paginated-list-footer-load-more"]',
    ) as HTMLButtonElement
    fireEvent.click(btn)

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(err, {
        fallback: 'Failed to load older messages',
      })
    })
  })

  it('reports a failed message and puts its text back', async () => {
    const err = new Error('send error')
    mockSendDirectMessage.mockRejectedValueOnce(err)

    render(
      <DirectMessagePageClient
        conversationId='conv-1'
        currentUserId='user-1'
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        initialParticipants={[recipient]}
        isOwner={false}
        initialParticipantAddPolicy='owner_only'
      />,
    )

    const textarea = screen.getByRole('textbox', { name: 'Direct message' })
    fireEvent.change(textarea, { target: { value: 'Test message' } })
    fireEvent.submit(textarea.closest('form')!)

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(err, { fallback: 'Failed to send message' })
    })
    expect(textarea).toHaveValue('Test message')
    expect(textarea).toHaveFocus()
  })
})
