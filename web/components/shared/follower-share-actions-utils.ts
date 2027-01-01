'use client'

import type { PublicUser } from '@/types/user'
import type { FollowerDistributionSendBody } from '@/lib/api/client/follower-distributions'

export function buildSendOptions(
  audience: Audience,
  selected: PublicUser[],
  note: string,
): FollowerDistributionSendBody {
  const input = note ? { note } : {}
  return audience === 'all_followers'
    ? { audience, ...input }
    : { audience, recipient_user_ids: selected.map(user => user.id), ...input }
}

export type Audience = 'all_followers' | 'selected_followers'

export function toggleFollowerSelection(
  selectedFollowers: PublicUser[],
  follower: PublicUser,
  maxSelected?: number,
): PublicUser[] {
  if (selectedFollowers.some(selected => selected.id === follower.id)) {
    return selectedFollowers.filter(selected => selected.id !== follower.id)
  }
  if (maxSelected !== undefined && selectedFollowers.length >= maxSelected) {
    return selectedFollowers
  }
  return [...selectedFollowers, follower]
}
