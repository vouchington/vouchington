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

/**
 * Response-facing `community_members` columns. Pass `alias` when the statement joins other
 * tables; omit it for single-table SELECT and RETURNING.
 */
export function communityMemberColumns(alias?: string): string {
  const prefix = alias ? `${alias}.` : ''
  return communityMemberColumnNames.map(column => `${prefix}${column}`).join(', ')
}
