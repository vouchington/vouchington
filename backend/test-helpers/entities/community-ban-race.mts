import { beginTransaction, read, write } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import { openOrGetOpenCase } from './_moderation-case-support.mts'

type OpenTestSerializableBanOptions = { communityId: string; userId: string; bannedById: string }

/**
 * Opens a SERIALIZABLE transaction that mirrors banUserFromCommunity's writes (snapshot read,
 * ban insert, reconciliation event, membership kick) and leaves it uncommitted, so a test can
 * commit another transaction beside it. test-helpers cannot import the service, so the steps are
 * repeated here. Dispose the handle to release the connection.
 */
export async function openTestSerializableBanTransaction(options: OpenTestSerializableBanOptions) {
  const caseId = await openOrGetOpenCase({ entityType: 'user', entityId: options.userId })
  const transaction = await beginTransaction({ serializable: true })
  try {
    const query = { query: transaction }
    // The first read fixes the snapshot before the other transaction commits.
    const { rows: before } = await write<{ user_id: string }>(
      sql`/* openTestSerializableBanTransaction:snapshot */
      SELECT user_id FROM community_members
      WHERE community_id = ${options.communityId} AND user_id = ${options.userId}
        AND removed_at IS NULL`,
      query,
    )
    await write(
      sql`/* openTestSerializableBanTransaction:ban */
      INSERT INTO community_bans (community_id, user_id, banned_by_id, case_id)
      VALUES (${options.communityId}, ${options.userId}, ${options.bannedById}, ${caseId})`,
      query,
    )
    await write(
      sql`/* openTestSerializableBanTransaction:reconciliation */
      INSERT INTO community_ban_reconciliations (community_id, user_id)
      VALUES (${options.communityId}, ${options.userId})`,
      query,
    )
    await write(
      sql`/* openTestSerializableBanTransaction:kick */
      UPDATE community_members
      SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${options.bannedById}
      WHERE community_id = ${options.communityId} AND user_id = ${options.userId}
        AND removed_at IS NULL AND role <> 'owner'`,
      query,
    )
    return {
      snapshotMemberCount: before.length,
      /** Resolves to the commit error, such as a 40001 serialization failure, or undefined. */
      commit: async (): Promise<unknown> => {
        try {
          await transaction.commit()
          return undefined
        } catch (err) {
          return err
        }
      },
      [Symbol.asyncDispose]: () => transaction[Symbol.asyncDispose](),
    }
  } catch (err) {
    await transaction[Symbol.asyncDispose]()
    throw err
  }
}

/** Lists the community id when the visibility predicate, which aliases communities as c, admits it. */
export async function listTestCommunityIdsVisibleWhere(
  communityId: string,
  visibility: SQLStatement,
): Promise<string[]> {
  const { rows } = await read<{ id: string }>(
    sql`/* listTestCommunityIdsVisibleWhere */
    SELECT c.id FROM communities c WHERE c.id = ${communityId} AND `.append(visibility),
    { readOnly: false },
  )
  return rows.map(row => row.id)
}
