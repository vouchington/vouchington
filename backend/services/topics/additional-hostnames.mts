import {
  beginTransaction,
  read,
  write,
  withTransactionOptions,
  registerPostCommitAction,
} from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import { normalizeHostname } from '@ts-shared/utils/urls'
import { invalidate } from '@services/entity-cache'
import { upsertUrlHostnames } from '@services/urls-hostnames'
import { prepareUrlHostnamesForOwnedMutation } from '@services/urls-hostnames/upsert'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export type TopicAdditionalHostname = {
  hostname_id: string
  hostname: string
  topic_id: string
  created_at: Date
}

export const getAdditionalHostnames = async (
  topicId: string,
  options: QueryOptions & { limit?: number; after?: { id: string } } = {},
): Promise<{ results: TopicAdditionalHostname[]; hasNextPage: boolean }> => {
  assert(isUUID(topicId), 422, 'topic_id must be a valid UUID')
  const limit = Math.max(1, Math.min(100, options.limit ?? 25))
  const query = sql`/* getAdditionalHostnames */
    SELECT uh.id AS hostname_id, uh.hostname, ${topicId}::uuid AS topic_id, uh.created_at
    FROM url_hostnames uh
    JOIN topics topic ON topic.id = uh.topic_id
    WHERE topic.id = ${topicId}
      AND topic.deleted_at IS NULL
      AND topic.merged_into_topic_id IS NULL
      AND uh.id IS DISTINCT FROM topic.hostname_id`
  if (options.after) {
    query.append(sql` AND uh.id > ${options.after.id}`)
  }
  query.append(' ORDER BY uh.id ASC')
  // Cost continuation pages with an unknown limit so custom plans prefer the ordered seek
  // over reading and sorting the topic's remaining hostnames.
  query.append(options.after ? sql` LIMIT (SELECT ${limit + 1}::bigint)` : sql` LIMIT ${limit + 1}`)
  const { rows } = await read(query, options)
  const hasNextPage = rows.length > limit
  const results = rows.slice(0, limit) as TopicAdditionalHostname[]
  return { results, hasNextPage }
}

export const addAdditionalHostname = async (
  topicId: string,
  hostname: string,
  userId: string,
  options: QueryOptions = {},
): Promise<TopicAdditionalHostname> => {
  assert(isUUID(topicId), 422, 'topic_id must be a valid UUID')
  assert(hostname && typeof hostname === 'string', 422, 'hostname is required')
  const normalizedHostname = normalizeHostname(hostname)
  assert(normalizedHostname !== null, 422, 'Invalid hostname format')

  if (!options.query) {
    if (options.client)
      return withTransactionOptions(options, query =>
        addAdditionalHostname(topicId, hostname, userId, { query }),
      )
    await using query = await beginTransaction()
    const result = await addAdditionalHostname(topicId, hostname, userId, { query })
    await query.commit()
    return result
  }

  return withTransactionOptions(options, query =>
    addAdditionalHostnameInTransaction(topicId, normalizedHostname!, userId, { query }),
  )
}

async function addAdditionalHostnameInTransaction(
  topicId: string,
  normalizedHostname: string,
  userId: string,
  options: { query: TransactionQuery },
): Promise<TopicAdditionalHostname> {
  const hostnameMap = await prepareUrlHostnamesForOwnedMutation(
    userId,
    [normalizedHostname],
    options.query,
  )
  const hostnameId = hostnameMap.values().next().value as string | undefined
  assert(hostnameId, 500, 'Failed to resolve hostname')
  await upsertUrlHostnames(userId, [normalizedHostname!], options)

  // Conflict check, update, and hostname fetch in one query.
  // The UPDATE only runs if the hostname is not the topic's own primary, not the primary
  // for another topic, and not already claimed by a different topic.
  const { rows } = await write(
    sql`/* addAdditionalHostname */ WITH target_topic AS (
      SELECT id, hostname_id FROM topics
      WHERE id = ${topicId} AND deleted_at IS NULL AND merged_into_topic_id IS NULL
    ), conflict_topic AS (
      SELECT 1 FROM topics
      WHERE hostname_id = ${hostnameId} AND id <> ${topicId}
        AND deleted_at IS NULL AND merged_into_topic_id IS NULL
      LIMIT 1
    ), upd AS (
      UPDATE url_hostnames uh
      SET topic_id = target_topic.id
      FROM target_topic
      WHERE uh.id = ${hostnameId}
        AND uh.id IS DISTINCT FROM target_topic.hostname_id
        AND NOT EXISTS (SELECT 1 FROM conflict_topic)
        AND (uh.topic_id IS NULL OR uh.topic_id = target_topic.id OR (
          SELECT TRUE FROM topics owner
          WHERE owner.id = uh.topic_id AND owner.deleted_at IS NULL AND owner.merged_into_topic_id IS NULL
        ) IS NOT TRUE)
      RETURNING uh.id
    ) SELECT uh.hostname, uh.created_at,
      EXISTS (SELECT 1 FROM target_topic) AS topic_exists,
      EXISTS (SELECT 1 FROM target_topic WHERE hostname_id = uh.id) AS is_own_primary,
      EXISTS (SELECT 1 FROM conflict_topic) AS is_primary_for_other,
      EXISTS (SELECT 1 FROM upd) AS updated
    FROM url_hostnames uh WHERE uh.id = ${hostnameId}`,
    options,
  )

  const row = rows[0] as
    | {
        hostname: string
        created_at: Date
        topic_exists: boolean
        is_own_primary: boolean
        is_primary_for_other: boolean
        updated: boolean
      }
    | undefined
  assert(row, 500, 'Failed to resolve hostname record')
  assert(row.topic_exists, 404, 'Topic not found')
  assert(!row.is_own_primary, 409, 'Hostname is already the primary hostname for this topic')
  assert(
    !row.is_primary_for_other,
    409,
    'Hostname is already the primary hostname for another topic',
  )
  assert(row.updated, 409, 'Hostname is already linked to another topic')

  registerPostCommitAction(options.query, () => invalidate.url_hostnames(hostnameId))

  return {
    hostname_id: hostnameId,
    hostname: row.hostname,
    topic_id: topicId,
    created_at: row.created_at,
  }
}

export const removeAdditionalHostname = async (
  topicId: string,
  hostnameId: string,
  options: QueryOptions = {},
): Promise<void> => {
  assert(isUUID(topicId), 422, 'topic_id must be a valid UUID')
  assert(isUUID(hostnameId), 422, 'hostname_id must be a valid UUID')

  if (!options.query) {
    if (options.client)
      return withTransactionOptions(options, query =>
        removeAdditionalHostname(topicId, hostnameId, { query }),
      )
    await using query = await beginTransaction()
    await removeAdditionalHostname(topicId, hostnameId, { query })
    await query.commit()
    return
  }
  return withTransactionOptions(options, query =>
    removeAdditionalHostnameInTransaction(topicId, hostnameId, { query }),
  )
}

async function removeAdditionalHostnameInTransaction(
  topicId: string,
  hostnameId: string,
  options: { query: TransactionQuery },
): Promise<void> {
  const { rows } = await write(
    sql`/* removeAdditionalHostname */ UPDATE url_hostnames uh
      SET topic_id = NULL
      FROM topics topic
      WHERE uh.id = ${hostnameId} AND uh.topic_id = ${topicId}
        AND topic.id = uh.topic_id AND topic.deleted_at IS NULL AND topic.merged_into_topic_id IS NULL
        AND uh.id IS DISTINCT FROM topic.hostname_id
      RETURNING uh.id`,
    options,
  )
  assert(rows.length > 0, 404, 'Additional hostname not found for this topic')
  registerPostCommitAction(options.query, () => invalidate.url_hostnames(hostnameId))
}
