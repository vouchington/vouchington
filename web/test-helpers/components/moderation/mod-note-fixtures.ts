import type { UserModerationContext, UserModNote } from '@/types/api-responses'

export const makeContext = (
  overrides: Partial<UserModerationContext> = {},
): UserModerationContext => ({
  account_age_ms: 86_400_000,
  trust_tier: 2,
  active_suspension: null,
  content_removal_count: 3,
  content_removal_count_capped: false,
  community_removal_count: 1,
  ...overrides,
})

export const makeNote = (overrides: Partial<UserModNote> = {}): UserModNote => ({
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
})

export const notesResponse = (
  notes: UserModNote[] = [],
  contextOverrides: Partial<UserModerationContext> = {},
) => ({
  context: makeContext(contextOverrides),
  notes,
  page_info: { has_next_page: false },
})
