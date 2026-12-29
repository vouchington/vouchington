import '@/test-helpers/next-navigation.mock-support'
import {
  makeMessage,
  makeThread,
  mockGetModmailThreadClient,
  mockOnError,
  mockGetModmailMessagesClient,
  mockResolveModmailThread,
  mockSendModmailMessage,
} from '@/test-helpers/app/communities/modmail-thread-client.mock-support'

import { ApiError } from '@vouchington/api-client'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ModmailThreadClient } from '../modmail-thread-client'

describe('ModmailThreadClient', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockGetModmailMessagesClient.mockResolvedValue({
      results: [makeMessage('incoming')],
      page_info: { has_next_page: false, end_cursor: null },
    })
  })

  it('renders thread view with no messages', () => {
    render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )
    expect(screen.getByText('No messages yet.')).toBeInTheDocument()
  })

  it('renders modmail-thread-view data-pw attribute', () => {
    const { container } = render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )
    expect(container.querySelector('[data-pw="modmail-thread-view"]')).not.toBeNull()
  })

  it('renders existing messages', () => {
    render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[makeMessage('msg-1')]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod={false}
      />,
    )
    expect(screen.getByText('Message msg-1')).toBeInTheDocument()
  })

  it('shows resolve button for mods on open threads', () => {
    const { container } = render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )
    expect(container.querySelector('[data-pw="modmail-resolve-button"]')).not.toBeNull()
  })

  it('hides resolve button for non-mods', () => {
    const { container } = render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod={false}
      />,
    )
    expect(container.querySelector('[data-pw="modmail-resolve-button"]')).toBeNull()
  })

  it('hides resolve button and compose form when thread is resolved', () => {
    const { container } = render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread({ resolved_at: '2026-01-01T00:00:00Z' })}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )
    expect(container.querySelector('[data-pw="modmail-resolve-button"]')).toBeNull()
    expect(container.querySelector('[data-pw="modmail-compose-input"]')).toBeNull()
  })

  it('calls sendModmailMessage on form submit', async () => {
    mockSendModmailMessage.mockResolvedValueOnce({ message: makeMessage('new-msg') })
    const { container } = render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )

    const textarea = container.querySelector(
      '[data-pw="modmail-compose-input"]',
    ) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'Hello there' } })

    const form = textarea.closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockSendModmailMessage).toHaveBeenCalledWith(
        'test-community',
        'thread-1',
        'Hello there',
        expect.any(String),
      )
    })
  })

  it('keeps a local draft without reporting a failed send when the moderator resolves', async () => {
    mockResolveModmailThread.mockResolvedValueOnce({
      thread: makeThread({ resolved_at: '2026-02-02T00:00:00Z' }),
    })
    render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Unsent note' } })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))
    await waitFor(() => expect(input).toHaveAttribute('readonly'))
    expect(input).toHaveValue('Unsent note')
    expect(screen.getByText('resolved')).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
    expect(mockSendModmailMessage).not.toHaveBeenCalled()
  })

  it('retries the closing answer read while keeping the rejected draft read-only', async () => {
    mockOnError.mockReturnValueOnce('Could not load the latest messages.')
    mockGetModmailMessagesClient.mockRejectedValueOnce(new Error('Offline'))
    mockSendModmailMessage.mockRejectedValueOnce(new ApiError('Conflict', 409))
    mockGetModmailThreadClient.mockResolvedValueOnce({
      thread: makeThread({ resolved_at: '2026-02-02T00:00:00Z' }),
    })
    render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: ' Draft to keep ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(
      await screen.findByText('This thread was resolved. Your reply was not sent.'),
    ).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(input).toHaveValue(' Draft to keep ')
    expect(await screen.findByText('Message incoming')).toBeVisible()
    expect(input).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull()
    expect(mockSendModmailMessage).toHaveBeenCalledTimes(1)
  })

  it.each([409, 503])('keeps a failed send retryable on an open thread (%i)', async status => {
    const failure = new ApiError('Failed to send', status)
    mockSendModmailMessage.mockRejectedValueOnce(failure)
    mockGetModmailThreadClient.mockResolvedValueOnce({ thread: makeThread() })
    mockSendModmailMessage.mockResolvedValueOnce({ message: makeMessage('retry') })
    render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod={false}
      />,
    )
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Retry me' } })
    const send = screen.getByRole('button', { name: 'Send' })
    fireEvent.click(send)
    await waitFor(() => expect(send).toBeEnabled())
    expect(input).toHaveValue('Retry me')
    expect(mockGetModmailThreadClient).toHaveBeenCalledTimes(status === 409 ? 1 : 0)
    expect(mockOnError).toHaveBeenCalledWith(failure, expect.anything())
    expect(input).not.toHaveAttribute('readonly')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(send)
    expect(await screen.findByText('Message retry')).toBeInTheDocument()
  })

  it('shows load more button when initialHasMore is true', () => {
    const { container } = render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[]}
        initialHasMore
        initialEndCursor='cursor-1'
        isMod
      />,
    )
    expect(container.querySelector('[data-pw="paginated-list-footer-load-more"]')).not.toBeNull()
  })

  it('calls getModmailMessagesClient on load more click', async () => {
    mockGetModmailMessagesClient.mockResolvedValueOnce({
      results: [makeMessage('older-msg')],
      page_info: { has_next_page: false, end_cursor: null },
    })

    const { container } = render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[makeMessage('msg-1')]}
        initialHasMore
        initialEndCursor='cursor-1'
        isMod
      />,
    )

    const loadMoreBtn = container.querySelector(
      '[data-pw="paginated-list-footer-load-more"]',
    ) as HTMLButtonElement
    fireEvent.click(loadMoreBtn)

    await waitFor(() => {
      expect(mockGetModmailMessagesClient).toHaveBeenCalledWith('test-community', 'thread-1', {
        after: 'cursor-1',
      })
    })
  })
})
