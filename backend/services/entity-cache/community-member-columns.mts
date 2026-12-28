import type { CommunityMember } from '@voucha/types/entities/community'

export type CommunityMemberColumn = Exclude<keyof CommunityMember, '__entity_type'>

// Every declared CommunityMember column and nothing else: internal moderation and vacation
// columns stay out of member responses.
export const communityMemberColumnNames = Object.keys({
  id: true,
  community_id: true,
  user_id: true,
  role: true,
  approved_by_id: true,
  created_at: true,
  updated_at: true,
  removed_at: true,
  removed_by_id: true,
} satisfies Record<CommunityMemberColumn, true>) as readonly CommunityMemberColumn[]

/** Unqualified response-facing `community_members` columns for single-table SELECT/RETURNING. */
export const COMMUNITY_MEMBER_COLUMNS =
  'id, community_id, user_id, role, approved_by_id, created_at, updated_at, removed_at, removed_by_id'

/** Response-facing `community_members` columns qualified with the `loaded` alias. */
export const LOADED_COMMUNITY_MEMBER_COLUMNS =
  'loaded.id, loaded.community_id, loaded.user_id, loaded.role, loaded.approved_by_id, loaded.created_at, loaded.updated_at, loaded.removed_at, loaded.removed_by_id'
