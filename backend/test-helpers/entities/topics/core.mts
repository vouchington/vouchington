import { invalidateTestTopics } from './invalidate.mts'
import { getTopicCacheKeys } from '../../../services/entity-cache/keys.mts'
import { invalidateResolvedTopicKeysStrict } from '../../../services/entity-cache/invalidate-strict.mts'
import { randomBytes } from 'node:crypto'
import { read, write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'

export async function updateTopicMarkdown(topicId: string, markdown: string): Promise<void> {
  await write(
    sql`/* updateTopicMarkdown */ UPDATE topics SET markdown = ${markdown} WHERE id = ${topicId}`,
  )
  await invalidateTestTopics(topicId)
}

export async function updateTopicName(topicId: string, name: string): Promise<void> {
  const previousKeys = await getTopicCacheKeys(topicId)
  await write(sql`/* updateTopicName */ UPDATE topics SET name = ${name} WHERE id = ${topicId}`)
  await invalidateResolvedTopicKeysStrict([...previousKeys, ...(await getTopicCacheKeys(topicId))])
}

export async function insertTestTopic(
  data: {
    id?: string
    name: string
    slug: string
    createdById: string
    embeddingSha256?: string
    topicType?: string
    is_noindexed?: boolean
    allowReviews?: boolean
    hostnameId?: string | null
    aliases?: string[]
    provenance?: ContentProvenance
  },
  options?: QueryOptions,
): Promise<string> {
  const embeddingSha256 = data.embeddingSha256 || `\\x${randomBytes(32).toString('hex')}`
  const topicType = data.topicType || 'topic'
  const noindex = data.is_noindexed ?? false
  const allowReviews = data.allowReviews ?? true
  const hostnameId = data.hostnameId === undefined ? null : data.hostnameId
  const aliases = data.aliases ?? []
  const { rows } = await write<{ id: string }>(
    sql`/* insertTestTopic */
    INSERT INTO topics (id, name, slug, created_by_id, topic_type, is_noindexed, should_allow_reviews, hostname_id, gemini_embedding_2_content_sha256, aliases, created_via, created_via_oauth_client_id)
    VALUES (COALESCE(${data.id ?? null}::uuid, uuidv7()), ${data.name}, ${data.slug}, ${data.createdById}, ${topicType}, ${noindex}, ${allowReviews}, ${hostnameId}, ${embeddingSha256}, ${aliases}, ${data.provenance?.createdVia ?? 'system'}, ${data.provenance?.oauthClientId ?? null})
    RETURNING id
  `,
    options,
  )
  const topicId = rows[0].id
  await write(
    sql`/* insertTestTopic */
    INSERT INTO topic_metrics (topic_id) VALUES (${topicId})
    ON CONFLICT (topic_id) DO NOTHING
  `,
    options,
  )
  return topicId
}

export async function insertTestTopicsAndExplicitPostCategories({
  count,
  createdById,
  postId,
  prefix,
}: {
  count: number
  createdById: string
  postId: string
  prefix: string
}): Promise<string[]> {
  const batchToken = randomBytes(16).toString('hex')
  const { rows } = await write<{
    topic_id: string
  }>(sql`/* insertTestTopicsAndExplicitPostCategories */
    WITH inserted_topics AS (
      INSERT INTO topics (name, slug, created_by_id, gemini_embedding_2_content_sha256, created_via)
      SELECT
        ${prefix} || ' topic ' || series.ordinal,
        ${prefix} || '-topic-' || series.ordinal,
        ${createdById},
        sha256((${prefix} || ':' || series.ordinal || ':' || ${batchToken})::bytea),
        'system'
      FROM generate_series(1, ${count}) AS series(ordinal)
      RETURNING id
    )
    INSERT INTO post_explicit_topic_categories (post_id, topic_id)
    SELECT ${postId}, id FROM inserted_topics
    RETURNING topic_id
  `)
  return rows.map(row => row.topic_id)
}

export async function insertTestTopicBatch(options: {
  count: number
  createdById: string
  prefix: string
}): Promise<string[]> {
  const batchToken = randomBytes(16).toString('hex')
  const { rows } = await write<{ id: string }>(sql`/* insertTestTopicBatch */
    INSERT INTO topics (name, slug, created_by_id, gemini_embedding_2_content_sha256, created_via)
    SELECT
      ${options.prefix} || ' topic ' || series.ordinal,
      ${options.prefix} || '-topic-' || series.ordinal,
      ${options.createdById},
      sha256((${options.prefix} || ':' || series.ordinal || ':' || ${batchToken})::bytea),
      'system'
    FROM generate_series(1, ${options.count}) AS series(ordinal)
    RETURNING id
  `)
  return rows.map(row => row.id)
}

export async function hardDeleteTestTopics(topicIds: readonly string[]): Promise<void> {
  if (topicIds.length === 0) return
  const previousKeys = await getTopicCacheKeys(topicIds)
  await write(
    sql`/* hardDeleteTestTopics */ DELETE FROM topics WHERE id = ANY(${topicIds}::uuid[])`,
  )
  await invalidateResolvedTopicKeysStrict(previousKeys)
}

export async function getTestTopicCreatedById(topicId: string): Promise<string | null> {
  const { rows } = await read<{ created_by_id: string | null }>(sql`/* getTestTopicCreatedById */
    SELECT created_by_id FROM topics WHERE id = ${topicId}
  `)
  return rows[0]?.created_by_id ?? null
}

export async function getTestTopicAliasRowVersion(aliasId: string): Promise<string> {
  const { rows } = await write<{ row_version: string }>(sql`/* getTestTopicAliasRowVersion */
    SELECT xmin::text AS row_version
    FROM topic_aliases
    WHERE id = ${aliasId}
  `)
  return rows[0]!.row_version
}

export async function hasUniqueSlugIndexOnTopics(): Promise<boolean> {
  const { rows } = await read(sql`/* hasUniqueSlugIndexOnTopics */
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = CURRENT_SCHEMA()
      AND tablename = 'topics'
      AND indexdef ILIKE 'CREATE UNIQUE INDEX%ON%topics%(slug)%'
      AND indexdef NOT ILIKE '%LOWER%'
  `)
  return rows.length > 0
}

export async function addSpendingCategoryToTopic(topicId: string): Promise<string> {
  const { rows } = await write<{ topic_id: string }>(sql`/* addSpendingCategoryToTopic */
    INSERT INTO spending_category_topics (topic_id)
    VALUES (${topicId})
    RETURNING topic_id
  `)
  return rows[0].topic_id
}
