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
  const current = await lockServerTopic(query, topicId)
  if (!current) return
  const isMoved = next.hostnameId !== undefined && next.hostnameId !== current.hostname_id
  const isRetyped = next.topicType !== undefined && next.topicType !== 'fediverse_instance'
  if (isMoved || isRetyped) await assertServerBlockKept(query, topicId)
}

/** Locks the topic only when it is a fediverse server: no other topic carries a block. */
async function lockServerTopic(
  query: TransactionQuery,
  topicId: string,
): Promise<{ hostname_id: string | null } | undefined> {
  // ast-grep-ignore: no-three-sequential-awaits -- the setting, the lock and the reset share the transaction
  await query(`/* lockServerTopic:boundWait */ SELECT set_config('lock_timeout', '500ms', true)`)
  try {
    // lock-reason: prevents: an edit lifting a server block that commits at the same time; writer: setIntegrationStatusAsAdmin
    const { rows } = await query<{ hostname_id: string | null }>(sql`/* lockServerTopic */
      SELECT hostname_id FROM topics
      WHERE id = ${topicId} AND topic_type = 'fediverse_instance'
        AND deleted_at IS NULL AND merged_into_topic_id IS NULL
      FOR UPDATE`)
    // The rest of the edit waits as it did before.
    await query(`/* lockServerTopic:unboundWait */ SET LOCAL lock_timeout TO DEFAULT`)
    return rows[0]
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === '55P03') {
      throw createHttpError(409, 'The fediverse server is being updated. Try again.', {
        cause: err,
      })
    }
    throw err
  }
}
