import type { TransactionQuery } from '@data-stores/psql'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'

/**
 * A block on a fediverse server lives on its topic, so merging the topic away, moving it to another
 * hostname or changing its type would let the server back in with no decision on record. The caller
 * holds the topic `FOR UPDATE`: recording a block takes a key-share lock on it.
 */
export async function assertServerBlockKept(
  query: TransactionQuery,
  topicId: string,
): Promise<void> {
  const { rows } = await query<{ topic_id: string }>(sql`/* assertServerBlockKept */
    SELECT topic_id FROM fediverse_instance_topics
    WHERE topic_id = ${topicId} AND integration_status = 'blocked'`)
  if (rows.length === 0) return
  throw createHttpError(409, 'Allow this fediverse server before changing its topic', {
    code: 'fediverse_server_blocked',
    topic_id: topicId,
  })
}

/** Refuses an edit that would take a blocked server's topic off its hostname or out of its type. */
export async function assertEditKeepsServerBlock(
  query: TransactionQuery,
  topicId: string,
  next: { hostnameId?: string | null; topicType?: string },
): Promise<void> {
  // lock-reason: prevents: an edit lifting a server block that commits at the same time; writer: setIntegrationStatusAsAdmin
  const { rows } = await query<{ topic_type: string; hostname_id: string | null }>(
    sql`/* assertEditKeepsServerBlock */
    SELECT topic_type, hostname_id FROM topics
    WHERE id = ${topicId} AND deleted_at IS NULL AND merged_into_topic_id IS NULL
    FOR UPDATE`,
  )
  const current = rows[0]
  if (current?.topic_type !== 'fediverse_instance') return
  const isMoved = next.hostnameId !== undefined && next.hostnameId !== current.hostname_id
  const isRetyped = next.topicType !== undefined && next.topicType !== current.topic_type
  if (isMoved || isRetyped) await assertServerBlockKept(query, topicId)
}
