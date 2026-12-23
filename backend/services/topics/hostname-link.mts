import {
  beginTransaction,
  read,
  registerPostCommitAction,
  withTransactionOptions,
  write,
} from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { enqueueHostnameCacheInvalidation } from '@services/entity-cache/hostname-invalidation-work'
import { drainHostnameCacheInvalidationWork } from '@services/entity-cache/hostname-invalidation-drain'
type TopicHostnameLinkValidation = {
  topic_exists: boolean
  hostname_exists: boolean
  hostname_topic_id: string | null
}
async function getTopicHostnameLinkValidation(
  topicId: string,
  hostnameId: string,
  options: QueryOptions = {},
): Promise<TopicHostnameLinkValidation | undefined> {
  const { rows } = await read(
    sql`/* getTopicHostnameLinkValidation */
      WITH topic_row AS (
        SELECT 1
        FROM topics
        WHERE id = ${topicId}
          AND deleted_at IS NULL
          AND merged_into_topic_id IS NULL
      ),
      hostname_row AS (
        SELECT id, topic_id
        FROM url_hostnames
        WHERE id = ${hostnameId}
      )
      SELECT
        EXISTS (SELECT 1 FROM topic_row) AS topic_exists,
        EXISTS (SELECT 1 FROM hostname_row) AS hostname_exists,
        (SELECT topic_id FROM hostname_row) AS hostname_topic_id
    `,
    options,
  )
  return rows[0] as TopicHostnameLinkValidation | undefined
}
async function clearOtherHostnameLinks(
  topicId: string,
  hostnameId: string | null,
  query: TransactionQuery,
): Promise<void> {
  // Clears only the current primary hostname (via topics.hostname_id), not additional hostnames; skips if it equals the new primary.
  const { rows, rowCount } = await write<{ id: string | null; hostname: string | null }>(
    sql`/* clearOtherHostnameLinks */
      WITH active_topic AS (
        SELECT hostname_id FROM topics
        WHERE id = ${topicId} AND deleted_at IS NULL AND merged_into_topic_id IS NULL
      ), cleared AS (
        UPDATE url_hostnames
        SET topic_id = NULL
        WHERE id = (SELECT hostname_id FROM active_topic)
          AND topic_id = ${topicId}
          AND (${hostnameId}::uuid IS NULL OR id <> ${hostnameId}::uuid)
        RETURNING id, hostname
      )
      SELECT cleared.id, cleared.hostname FROM active_topic LEFT JOIN cleared ON TRUE
    `,
    { query },
  )
  // A revival before the next statement must not turn skipped cleanup into a successful move.
  assert(rowCount === 1, 409, 'Topic was merged or deleted')
  evictHostnamesAfterCommit(query, rows)
}
/** Cached hostnames carry `topic_id`. The rows name both cache keys, so eviction reads nothing. */
function evictHostnamesAfterCommit(
  query: TransactionQuery,
  rows: ReadonlyArray<{ id: string | null; hostname: string | null }>,
): void {
  const changed = rows.filter(row => row.id !== null)
  if (changed.length > 0)
    registerPostCommitAction(query, () => invalidate.url_hostnames(...changed))
}
async function updateTopicHostnameId(
  topicId: string,
  hostnameId: string | null,
  query: TransactionQuery,
): Promise<void> {
  const { rowCount } = await query(sql`/* updateTopicHostnameId */
      UPDATE topics
      SET hostname_id = ${hostnameId}::uuid
      WHERE id = ${topicId} AND deleted_at IS NULL AND merged_into_topic_id IS NULL
    `)
  assert(rowCount === 1, 409, 'Topic was merged or deleted')
  if (hostnameId) {
    const { rows } = await query<{ id: string }>(sql`/* updateTopicHostnameId:promotePublic */
        UPDATE url_hostnames
        SET publicly_introduced_at = COALESCE(publicly_introduced_at, CURRENT_TIMESTAMP)
        WHERE id = ${hostnameId}::uuid AND publicly_introduced_at IS NULL
        RETURNING id`)
    if (rows.length > 0) {
      const hostnameIds = rows.map(row => row.id)
      await enqueueHostnameCacheInvalidation(query, hostnameIds)
      registerPostCommitAction(query, async () => {
        await drainHostnameCacheInvalidationWork({ hostnameIds })
      })
    }
  }
}
async function assignHostnameToTopic(
  topicId: string,
  hostnameId: string,
  query: TransactionQuery,
): Promise<void> {
  const { rows } = await write<{ id: string; hostname: string }>(
    sql`/* assignHostnameToTopic */
      UPDATE url_hostnames
      SET topic_id = ${topicId}
      WHERE id = ${hostnameId}::uuid
      RETURNING id, hostname
    `,
    { query },
  )
  evictHostnamesAfterCommit(query, rows)
}
async function assertTopicHostnameLinkIsValid(
  topicId: string,
  hostnameId: string,
  options: QueryOptions = {},
): Promise<void> {
  assert(isUUID(topicId), 422, 'topic_id must be a valid UUID')
  assert(isUUID(hostnameId), 422, 'hostname_id must be a valid UUID')
  const row = await getTopicHostnameLinkValidation(topicId, hostnameId, options)
  assert(row?.topic_exists, 422, 'topic_id must reference an existing topic')
  assert(row?.hostname_exists, 422, 'hostname_id must reference an existing hostname')
  assert(
    row.hostname_topic_id === null || row.hostname_topic_id === topicId,
    409,
    'Hostname is already linked to another topic',
  )
}
/**
 * RSS feed links set topics.hostname_id, not domain ownership in url_hostnames.topic_id.
 * Clear only a legacy claim on the previous primary hostname when a feed URL moves.
 */
export async function linkHostnameToSourceTopic(
  topicId: string,
  hostnameId: string,
  options: QueryOptions = {},
): Promise<void> {
  return withTopicHostnameTransaction(options, async query => {
    await clearOtherHostnameLinks(topicId, hostnameId, query)
    await updateTopicHostnameId(topicId, hostnameId, query)
  })
}
export { assertTopicHasHostname } from './assert-topic-has-hostname.mts'

export async function setTopicHostnameLink(
  topicId: string,
  hostnameId: string | null,
  options: QueryOptions = {},
): Promise<void> {
  return withTopicHostnameTransaction(options, async query => {
    const transaction = { query }
    if (hostnameId) await assertTopicHostnameLinkIsValid(topicId, hostnameId, transaction)
    await clearOtherHostnameLinks(topicId, hostnameId, query)
    await updateTopicHostnameId(topicId, hostnameId, query)
    if (hostnameId) await assignHostnameToTopic(topicId, hostnameId, query)
  })
}

async function withTopicHostnameTransaction(
  options: QueryOptions,
  run: (query: TransactionQuery) => Promise<void>,
): Promise<void> {
  if (options.query || options.client) return withTransactionOptions(options, run)
  await using transaction = await beginTransaction()
  await run(transaction)
  await transaction.commit()
}
