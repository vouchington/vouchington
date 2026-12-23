import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { getUserPublicByAnyCachedBatch } from '@services/users/get-public-cached'
import type { PublicUser } from '@services/users/types'
import sql from 'sql-template-strings'

export type TopicContentUpdate = {
  updated_at: Date | string
  updated_by: Pick<PublicUser, (typeof EMBEDDED_USER_FIELDS)[number]>
}

/** The columns of `view_embedded_users`, which `view_users_public` also selects. */
const EMBEDDED_USER_FIELDS = [
  '__entity_type',
  'id',
  'username',
  'use_display_name_from',
  'display_account',
  'profile_image_id',
  'profile_image_placement',
  'roles',
  'account_type',
] as const

type Attribution = { updated_at: Date | string | null; updated_by_id: string | null }

// Fill from the primary so a lagging replica cannot repopulate an evicted entry. A topic nobody
// has edited still gets a row, so its answer is cached for the full lifetime.
const readAttribution = caches.topic_content_updates.cacheGetByAnyBatch<Attribution>(async ids => {
  const { rows } = await write<Attribution & { id: string }>(
    sql`/* getTopicContentAttributionBatch */
    SELECT id, content_updated_at AS updated_at, content_updated_by_id AS updated_by_id
    FROM topics
    WHERE id = ANY(${ids}::uuid[])
      AND deleted_at IS NULL
      AND merged_into_topic_id IS NULL`,
  )
  const byId = new Map(rows.map(({ id, ...attribution }) => [id, attribution]))
  return ids.map(id => byId.get(id) ?? null)
})

/**
 * The topic page's "last updated by". Only the editor's id and the time are cached here; the user
 * comes from the public user cache, which every change to that user already evicts.
 */
export async function getLatestTopicContentUpdate(
  topicId: string,
): Promise<TopicContentUpdate | null> {
  const [attribution] = await readAttribution([topicId])
  if (!attribution?.updated_by_id || !attribution.updated_at) return null
  const [user] = await getUserPublicByAnyCachedBatch([attribution.updated_by_id])
  if (!user) return null
  return {
    updated_at: attribution.updated_at,
    updated_by: Object.fromEntries(
      EMBEDDED_USER_FIELDS.map(field => [field, user[field]]),
    ) as TopicContentUpdate['updated_by'],
  }
}
