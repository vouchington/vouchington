import { setTopicExperienceFacet } from './experience-facet.mts'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueOnTopicCreated } from '@queues/entity-listeners/enqueues'
import { topicTypes } from '@voucha/types/entities/topic'
import type { CreateTopicUpdates, Topic } from './types.mts'
import { createTopicEmbeddingContent } from './content.mts'
import { ensureTopicTypeAttributes } from './ensure-type-attributes.mts'
import { setTopicHostnameLink } from './hostname-link.mts'
import { prepareTopicHostnameCreation } from './prepare-topic-hostname-creation.mts'
import type { PrivateUser } from '@services/users/types'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID, validateSlug } from '@modules/utils'
import { normalizeKey } from '@ts-shared/utils/strings'
import {
  beginTransaction,
  write,
  withTransactionOptions,
  registerPostCommitAction,
} from '@data-stores/psql'
import { mapTopicWithRedirect, type TopicRedirectRow } from './get-with-redirect-mapping.mts'
import { currentUserCanCreateTopic } from './authorization.mts'
import { getUrlById } from '@services/urls'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { addEntityBloomKeys } from '@services/entity-cache/bloom-filter-repair'
import { createTopicRevision, computeTopicChanges } from '@services/topic-revisions'
import { claimTopicAlias, linkTopicAlias } from './aliases.mts'
import { evictTopicHierarchyNeighbors } from './hierarchy-cached.mts'
import { invalidatePostsForTopicAliases } from './invalidate-posts-for-topic-aliases.mts'

export async function readCreatedTopic(topicId: string, options?: QueryOptions): Promise<Topic> {
  const { rows } = await write<TopicRedirectRow>(
    sql`/* createTopicReturning */
      SELECT
        view_topics.*,
        NULL::uuid AS source_topic_id,
        NULL::text AS source_topic_slug,
        NULL::text AS source_topic_type
      FROM view_topics
      WHERE view_topics.id = ${topicId}
      LIMIT 1
    `,
    options,
  )
  assert(rows[0], 500, 'Created topic was not readable')
  return mapTopicWithRedirect(rows[0]).topic
}

export async function finalizeCreatedTopic(
  topic: Topic,
  updates: CreateTopicUpdates,
): Promise<void> {
  const effects = [
    addEntityBloomKeys(
      'topics',
      [topic.id, topic.slug, topic.name, ...topic.aliases].map(normalizeKey),
    ),
    awaitReportedEnqueueAdmission(() => enqueueOnTopicCreated(topic.id, updates)),
  ]
  if (updates.source_topic_alias_id)
    effects.push(invalidatePostsForTopicAliases([updates.source_topic_alias_id]))
  await Promise.all(effects)
}

// on create, we create the minimum topic and expect all updates to happen after
export const createTopic = async (
  creator: PrivateUser,
  provenance: ContentProvenance,
  input: CreateTopicUpdates,
  options: QueryOptions = {},
) => {
  assert(currentUserCanCreateTopic(creator), 403, 'Forbidden')
  const topicType = input.topic_type || 'topic'
  assert(topicTypes[topicType], 422, `Invalid topic type: ${input.topic_type}`)

  assert(input.name, 422, 'Name is required')
  assert(input.slug, 422, 'Slug is required')
  validateSlug(input.slug)

  if (input.homepage_url_id !== undefined && input.homepage_url_id !== null) {
    assert(isUUID(input.homepage_url_id), 422, 'Invalid homepage_url_id')
  }

  const updates = { ...input, updated_by_id: creator.id }

  if (options.query || options.client)
    return withTransactionOptions(options, query =>
      createTopicInDatabase(creator, provenance, updates, { query }),
    )

  await using query = await beginTransaction()
  const createdTopic = await createTopicInDatabase(creator, provenance, updates, { query })
  await query.commit()
  await finalizeCreatedTopic(createdTopic, updates)
  return createdTopic
}

async function createTopicInDatabase(
  creator: PrivateUser,
  provenance: ContentProvenance,
  updates: CreateTopicUpdates,
  options: QueryOptions & { query: import('@data-stores/psql').TransactionQuery },
): Promise<Topic> {
  const topicType = updates.topic_type || 'topic'

  // Set current embedding content hash upon creation.
  const { content_sha256 } = createTopicEmbeddingContent({ name: updates.name })

  if (updates.homepage_url_id !== undefined && updates.homepage_url_id !== null) {
    const url = await getUrlById(updates.homepage_url_id, options)
    assert(url, 422, 'homepage_url_id does not reference a known URL')
  }

  const { hostnameId, revivalIds } = await prepareTopicHostnameCreation(
    creator.id,
    updates,
    options,
  )

  const { rows } = await write(
    sql`/* createTopicInDatabase */
    -- A revived topic keeps the provenance of the request that first created it.
    WITH revived_topic AS (
      UPDATE topics
      SET
        deleted_at = NULL,
        deleted_by_id = NULL,
        name = ${updates.name},
        topic_type = ${topicType},
        updated_by_id = ${creator.id},
        gemini_embedding_2_content_sha256 = ${content_sha256},
        homepage_url_id = ${updates.homepage_url_id ?? null}
      FROM topic_aliases source_alias
      WHERE source_alias.id = ${updates.source_topic_alias_id ?? null}
        AND topics.id = source_alias.topic_id
        AND topics.id = ANY(${revivalIds}::uuid[])
        AND topics.slug = ${updates.slug}
        AND topics.deleted_at IS NOT NULL
        AND topics.merged_into_topic_id IS NULL
      RETURNING topics.id
    ),
    inserted_topic AS (
      INSERT INTO topics (
        name,
        slug,
        topic_type,
        created_by_id,
        gemini_embedding_2_content_sha256,
        homepage_url_id,
        created_via,
        created_via_oauth_client_id
      )
      SELECT
        ${updates.name},
        ${updates.slug},
        ${topicType},
        ${creator.id},
        ${content_sha256},
        ${updates.homepage_url_id ?? null},
        ${provenance.createdVia},
        ${provenance.oauthClientId}
      WHERE NOT EXISTS (SELECT 1 FROM revived_topic)
      RETURNING id
    )
    SELECT id, TRUE AS revived FROM revived_topic
    UNION ALL
    SELECT id, FALSE AS revived FROM inserted_topic
  `,
    options,
  )

  const topicId = rows[0].id as string
  // A revived topic returns to its neighbors' cached lists and counts.
  if (rows[0].revived) {
    const evict = () => evictTopicHierarchyNeighbors(topicId)
    if (options?.query) registerPostCommitAction(options.query, evict)
    else await evict()
  }
  await ensureTopicTypeAttributes(topicId, topicType, options.query)
  if (updates.source_topic_alias_id) {
    await linkTopicAlias(topicId, updates.source_topic_alias_id, {
      ...options,
      skipSideEffects: true,
    })
  }
  await claimTopicAlias(topicId, updates.slug, options)
  if (updates.hostname !== undefined) {
    await setTopicHostnameLink(topicId, hostnameId ?? null, options)
  }

  if (updates.experience_template_key !== undefined) {
    await setTopicExperienceFacet(topicId, updates.experience_template_key, options)
  }
  const topic = await readCreatedTopic(topicId, options)
  const changes = computeTopicChanges(null, topic)
  await createTopicRevision(topicId, 'create', changes, creator.id, options)
  return topic
}
