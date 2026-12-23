import { write } from '@data-stores/psql'
import { isUUID } from '@modules/utils'
import { caches } from '@services/entity-cache/caches'
import createError from 'http-errors'
import type { FediverseInstanceAttributes } from './get-attributes.mts'

/** The columns any viewer may read, and the only ones a shared entry holds. */
export type PublicFediverseInstanceAttributes = Omit<
  FediverseInstanceAttributes,
  'nodeinfo_raw' | 'integration_status'
>

// Classification and topic merges evict after commit, and a miss reads the primary so a lagging
// replica cannot refill it. An allowlist decision changes no column held here.
const readPublicAttributes = caches.fediverse_instances.cacheGetByAnyBatch(
  async (topicIds: string[]) => {
    const { rows } = await write<PublicFediverseInstanceAttributes & { topic_id: string }>(
      `/* getFediverseInstanceAttributesByIdBatch */
      SELECT
        topic_id,
        software,
        protocol,
        nodeinfo_software_version,
        total_users,
        monthly_active_users,
        is_open_for_registrations
      FROM fediverse_instance_topics
      WHERE topic_id = ANY($1::uuid[])
    `,
      [topicIds],
    )
    const byTopicId = new Map(rows.map(({ topic_id, ...attributes }) => [topic_id, attributes]))
    return topicIds.map(topicId => byTopicId.get(topicId) ?? null)
  },
)

/** Public attributes in the order of `topicIds`, with null for a topic that has no row. */
export async function getPublicFediverseInstanceAttributesCachedBatch(
  topicIds: string[],
): Promise<Array<PublicFediverseInstanceAttributes | null>> {
  if (topicIds.length === 0) return []
  for (const topicId of topicIds) {
    if (!isUUID(topicId)) throw createError(422, `Invalid topic ID: ${topicId}`)
  }
  return readPublicAttributes(topicIds.map(topicId => topicId.toLowerCase()))
}
