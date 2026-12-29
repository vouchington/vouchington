import '@/test-helpers/next-navigation.mock-support'
import {
  makeThread,
  mockGetModmailMessagesClient,
  mockOnError,
  mockResolveModmailThread,
  mockSendModmailMessage,
} from '@/test-helpers/app/communities/modmail-thread-client.mock-support'

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModmailMessage } from '@/lib/api/client/modmail'
import { ModmailThreadClient } from '../modmail-thread-client'

describe('ModmailThreadClient — actions and error handling', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('calls resolveModmailThread when resolve button is clicked', async () => {
    mockResolveModmailThread.mockResolvedValueOnce({
      thread: makeThread({ resolved_at: '2026-01-02T00:00:00Z' }),
    })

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

    const resolveBtn = container.querySelector(
      '[data-pw="modmail-resolve-button"]',
    ) as HTMLButtonElement
    fireEvent.click(resolveBtn)

    await waitFor(() => {
      expect(mockResolveModmailThread).toHaveBeenCalledWith('test-community', 'thread-1')
    })
  })

  it('links the member and assigned moderator by username', () => {
    render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread({
          subject_user_id: 'subject-user',
          assigned_moderator_user_id: 'mod-user',
          assigned_moderator_username: 'sam',
        })}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )
    expect(screen.getByText('Member: alex')).toHaveAttribute('href', '/user/alex')
    expect(screen.getByText('Assigned to: sam')).toHaveAttribute('href', '/user/sam')
  })

  function renderUnnamedThread(deleted: boolean) {
    render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread({
          subject_user_id: 'subject-user',
          assigned_moderator_user_id: 'mod-user',
          subject_username: null,
          subject_deleted: deleted,
          assigned_moderator_username: null,
          assigned_moderator_deleted: deleted,
        })}
        initialMessages={[]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod
      />,
    )
  }

  it('links unnamed active members and moderators by ID', () => {
    renderUnnamedThread(false)
    expect(screen.getByText('Member')).toHaveAttribute('href', '/user/subject-user')
    expect(screen.getByText('Assigned to: Member')).toHaveAttribute('href', '/user/mod-user')
  })

  it('shows deleted accounts without profile links', () => {
    renderUnnamedThread(true)
    expect(screen.getByText('Member: Deleted user').closest('a')).toBeNull()
    expect(screen.getByText('Assigned to: Deleted user').closest('a')).toBeNull()
  })

  it('renders message with null created_by_id as System', () => {
    const msg: ModmailMessage = {
      id: 'sys-msg',
      conversation_id: 'thread-1',
      body_text: 'System message',
      created_by_id: null,
      created_at: '2026-01-01T00:00:00Z',
    }
    render(
      <ModmailThreadClient
        communitySlug='test-community'
        thread={makeThread()}
        initialMessages={[msg]}
        initialHasMore={false}
        initialEndCursor={null}
        isMod={false}
      />,
    )
    expect(screen.getByText('Community name')).toBeInTheDocument()
    expect(screen.queryByText('Member: alex')).toBeNull()
    expect(screen.getByText('Member')).toBeInTheDocument()
  })

  it('calls onError when getModmailMessagesClient fails', async () => {
    const err = new Error('load error')
    mockGetModmailMessagesClient.mockRejectedValueOnce(err)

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

    const loadMoreBtn = container.querySelector(
      '[data-pw="paginated-list-footer-load-more"]',
    ) as HTMLButtonElement
    fireEvent.click(loadMoreBtn)

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(err, {
        fallback: 'Failed to load more messages',
      })
    })
  })

  it('reports a failed message and puts its text back', async () => {
    const err = new Error('send error')
    mockSendModmailMessage.mockRejectedValueOnce(err)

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
    fireEvent.change(textarea, { target: { value: 'Hello!' } })
    fireEvent.submit(textarea.closest('form')!)

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(err, { fallback: 'Failed to send message' })
    })
    expect(textarea).toHaveValue('Hello!')
    expect(textarea).toHaveFocus()
  })

  it('calls onError when resolveModmailThread fails', async () => {
    const err = new Error('resolve error')
    mockResolveModmailThread.mockRejectedValueOnce(err)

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

    const resolveBtn = container.querySelector(
      '[data-pw="modmail-resolve-button"]',
    ) as HTMLButtonElement
    fireEvent.click(resolveBtn)

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(err, { fallback: 'Failed to resolve thread' })
    })
  })
})
