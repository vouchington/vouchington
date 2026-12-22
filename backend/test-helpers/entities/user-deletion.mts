import { waitForContendingWrite } from '../commit-during-write.mts'
import { getEntityRelationVoteTableIdentifier } from '@data-stores/psql/config-driven/utils/election-sql-identifiers'
import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import { beginTransaction, read, type TransactionQuery, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { hardDeleteTestPost } from './posts-deletion.mts'
import { getTestPostgresBackendProcessId } from '../postgres-lock-wait.mts'

export async function countTestBlueskyLinkAuthorizationsForUser(userId: string): Promise<number> {
  const { rows } = await read<{ count: number }>(
    sql`/* countTestBlueskyLinkAuthorizationsForUser */
    SELECT COUNT(*)::int AS count
    FROM bluesky_link_authorizations
    WHERE user_id = ${userId}
  `,
  )
  return rows[0]?.count ?? 0
}

export class TestUserDeletionWriterAborted extends Error {
  constructor() {
    super('Test user-deletion writer aborted before cleanup')
    this.name = 'TestUserDeletionWriterAborted'
  }
}

export async function startPausedTestUserDeletionWriter(
  writeWithinTransaction: (query: TransactionQuery) => Promise<void>,
): Promise<{
  abort(): void
  release(): void
  completed: Promise<void>
  processId: number
}> {
  let processId: number | undefined
  const inserted = Promise.withResolvers<void>()
  const decision = Promise.withResolvers<'abort' | 'commit'>()
  const completed = (async () => {
    await using query = await beginTransaction()
    processId = await getTestPostgresBackendProcessId(query)
    await writeWithinTransaction(query)
    inserted.resolve()
    if ((await decision.promise) === 'abort') throw new TestUserDeletionWriterAborted()
    await query.commit()
  })()
  void completed.catch(inserted.reject)
  await inserted.promise
  if (processId === undefined) throw new Error('Test writer did not acquire a PostgreSQL backend')
  return {
    processId,
    abort: () => decision.resolve('abort'),
    release: () => decision.resolve('commit'),
    completed,
  }
}

/** Holds the users row lock across an uncommitted soft deletion. */
export async function startPausedTestUserSoftDeletion(
  userId: string,
): Promise<{ completed: Promise<void>; holderProcessId: number; release(): void }> {
  const paused = await startPausedTestUserDeletionWriter(async query => {
    await query(sql`/* startPausedTestUserSoftDeletion:delete */
      UPDATE users SET deleted_at = CURRENT_TIMESTAMP WHERE id = ${userId}
    `)
  })
  return { ...paused, holderProcessId: paused.processId }
}

export async function countTestUserDeletionEntityRelationVotes(userId: string): Promise<number> {
  let count = 0
  for (const metadata of entityRelationMetadatum.filter(relation => relation.election)) {
    const statement = sql`/* countTestUserDeletionEntityRelationVotes */ SELECT COUNT(*)::int AS count FROM `
    statement.append(getEntityRelationVoteTableIdentifier(metadata.table_name))
    statement.append(sql` WHERE user_id = ${userId}`)
    // Each election has its own vote table and PostgreSQL cannot bind table names.
    const { rows } = await read<{ count: number }>(statement)
    count += rows[0]?.count ?? 0
  }
  return count
}

export async function withTestDeletionCandidateCascade<T>(
  candidateSqlMarker: string,
  cascade: () => Promise<void>,
  operation: (query: TransactionQuery) => Promise<T>,
): Promise<T> {
  await using transaction = await beginTransaction()
  let cascaded = false
  const query = Object.assign(
    async (sqlInput: Parameters<TransactionQuery>[0], values?: Parameters<TransactionQuery>[1]) => {
      // Run the deletion worker's query unchanged before simulating a cascade on its results.
      const result = await transaction(sqlInput, values)
      if (
        !cascaded &&
        result.rows.length > 0 &&
        typeof sqlInput !== 'string' &&
        sqlInput.text.includes(candidateSqlMarker)
      ) {
        cascaded = true
        await cascade()
      }
      return result
    },
    { client: transaction.client },
  ) as TransactionQuery
  const result = await operation(query)
  if (!cascaded) {
    throw new Error(`Deletion candidate cascade was not triggered for ${candidateSqlMarker}`)
  }
  await transaction.commit()
  return result
}

export async function withTestEntityRelationVoteCandidateCascade<T>(
  cascadePostIdAfterCandidateSelection: string,
  operation: (query: TransactionQuery) => Promise<T>,
): Promise<T> {
  return withTestDeletionCandidateCascade(
    'deleteUserEntityRelationVotesBatch:candidates',
    () => hardDeleteTestPost(cascadePostIdAfterCandidateSelection),
    operation,
  )
}

export async function rotateTestUserDeletionAttemptDuringProviderCall(
  requestId: string,
  successorAttemptId: string,
): Promise<void> {
  await write(
    sql`/* rotateTestUserDeletionAttemptDuringProviderCall */
    UPDATE user_deletion_requests
    SET processing_attempt_id = ${successorAttemptId},
        processing_started_at = NULL
    WHERE id = ${requestId}
  `,
  )
}

export async function isTestUserDeletionExternalWorkCompleted(requestId: string): Promise<boolean> {
  const { rows } = await read<{ completed: boolean }>(
    sql`/* isTestUserDeletionExternalWorkCompleted */
    SELECT completed_at IS NOT NULL AS completed
    FROM user_deletion_external_works
    WHERE request_id = ${requestId}
  `,
  )
  return rows[0]?.completed ?? false
}

export async function getTestUserDeletionExternalWorkKeys(
  requestId: string,
  workKind: 's3-export',
): Promise<string[]> {
  const { rows } = await read<{ work_key: string }>(
    sql`/* getTestUserDeletionExternalWorkKeys */
    SELECT work_key
    FROM user_deletion_external_works
    WHERE request_id = ${requestId} AND work_kind = ${workKind}
    ORDER BY work_key
  `,
  )
  return rows.map(row => row.work_key)
}

export {
  insertTestUserDeletionPostVotes,
  countTestUserDeletionPostVotes,
  insertTestUserDeletionLists,
  countTestUserDeletionActiveLists,
  insertTestUserDeletionFollowPostRelations,
  countTestUserDeletionFollowPostRelations,
} from './user-deletion-batch-fixtures.mts'

export async function readDeletedAuthorPosts(userId: string) {
  const { rows } = await write(sql`/* readDeletedAuthorPosts */
 SELECT users.deleted_at, posts.id AS post_id FROM users
 LEFT JOIN posts ON posts.created_by_id=users.id WHERE users.id=${userId}`)
  return rows
}

export async function deleteDuringPostCreation(userId: string, create: () => Promise<unknown>) {
  await using holder = await beginTransaction()
  await holder(
    sql`/* deleteDuringPostCreation */ UPDATE users SET deleted_at=now() WHERE id=${userId}`,
  )
  const creation = create().catch((err: unknown) => err)
  await waitForContendingWrite(holder, 'lockActiveUserSubjectsForMutation', creation)
  await holder.commit()
  return await creation
}
