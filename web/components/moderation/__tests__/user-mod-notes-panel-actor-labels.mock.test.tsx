import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { mockGetUserModerationContext } = vi.hoisted(() => ({
  mockGetUserModerationContext: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/users'), () => ({
  getUserModerationContext: mockGetUserModerationContext,
  createUserModNote: vi.fn<VitestLooseMock>(),
  deleteUserModNote: vi.fn<VitestLooseMock>(),
}))

import { UserModNotesPanel } from '../user-mod-notes-panel'
import type { UserModNote } from '@/types/api-responses'

function makeNote(overrides: Partial<UserModNote> = {}): UserModNote {
  return {
    id: 'note-1',
    created_at: '2026-01-01T00:00:00.000Z',
    target_user_id: 'user-abc',
    author_user_id: 'admin-00000001',
    author_username: 'moderator',
    author_display_name: null,
    author_is_deleted: false,
    community_id: null,
    community_name: null,
    body: 'Test moderator note',
    deleted_at: null,
    ...overrides,
  }
}

function mockNotes(notes: UserModNote[]) {
  mockGetUserModerationContext.mockResolvedValueOnce({
    context: {
      account_age_ms: 86_400_000,
      trust_tier: 2,
      active_suspension: null,
      content_removal_count: 3,
      content_removal_count_capped: false,
      community_removal_count: 1,
    },
    notes,
    page_info: { has_next_page: false },
  })
}

describe('UserModNotesPanel actor labels', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('renders named note author', async () => {
    mockNotes([makeNote()])
    render(<UserModNotesPanel targetUserId='user-abc' />)
    expect(await screen.findByText('moderator')).toBeInTheDocument()
  })

  it('renders Unnamed user for an unnamed active note author', async () => {
    mockNotes([
      makeNote({
        author_username: null,
        author_display_name: null,
        author_is_deleted: false,
      }),
    ])
    render(<UserModNotesPanel targetUserId='user-abc' />)
    expect(await screen.findByText('Unnamed user')).toBeInTheDocument()
    expect(screen.queryByText('Deleted user')).not.toBeInTheDocument()
  })

  it('renders Deleted user for a soft-deleted note author', async () => {
    mockNotes([
      makeNote({
        author_username: null,
        author_display_name: null,
        author_is_deleted: true,
      }),
    ])
    render(<UserModNotesPanel targetUserId='user-abc' />)
    expect(await screen.findByText('Deleted user')).toBeInTheDocument()
    expect(screen.queryByText('Unnamed user')).not.toBeInTheDocument()
  })
})
