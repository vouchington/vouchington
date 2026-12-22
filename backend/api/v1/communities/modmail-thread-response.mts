import { getUserPublicByAnyCachedBatch } from '@services/entity-fetch/get'
import type { ModmailThread } from '@services/modmail/types'

export async function withModmailNames(threads: ModmailThread[], communityName: string) {
  const ids = new Set<string>()
  for (const thread of threads) {
    if (thread.subject_user_id) ids.add(thread.subject_user_id)
    if (thread.assigned_moderator_user_id) ids.add(thread.assigned_moderator_user_id)
  }
  const users = await getUserPublicByAnyCachedBatch([...ids])
  const names = new Map<string, string | null>()
  for (const user of users) {
    if (user) names.set(user.id, user.username ?? null)
  }
  return threads.map(thread => ({
    ...thread,
    community_name: communityName,
    subject_deleted: thread.subject_user_id !== null && !names.has(thread.subject_user_id),
    assigned_moderator_deleted:
      thread.assigned_moderator_user_id !== null && !names.has(thread.assigned_moderator_user_id),
    subject_username: thread.subject_user_id
      ? (names.get(thread.subject_user_id) ?? null)
      : null,
    assigned_moderator_username: thread.assigned_moderator_user_id
      ? (names.get(thread.assigned_moderator_user_id) ?? null)
      : null,
  }))
}
