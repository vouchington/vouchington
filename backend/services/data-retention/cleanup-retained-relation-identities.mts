import { listRetainedRelationPage } from './list-retained-relation-page.mts'
import {
  beginTransaction,
  read,
  withTransactionOptions,
  type QueryOptions,
} from '@data-stores/psql'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'
import {
  electedRelationMetadata,
  getElectedRelationTargetColumn,
} from '@services/users/relation-impact-targets'
import { topicMergeRelationScratchNames } from '@voucha/types/entities/topic-merge-relation-scratch'

export type RetainedRelationIdentityCleanupPage = {
  relationTable: string
  scanned: number
  deleted: number
  hasMore: boolean
}

export type RetainedRelationIdentityKey = { subjectId: string; relationId: string }

type RetainedRelationCleanupCursor = {
  entity_relation: string
  cursor_subject_id: string | null
  cursor_relation_id: string | null
}

const NIL_UUID = '00000000-0000-0000-0000-000000000000'

/** Enum primary keys bound this inventory to the elected families; reads never change progress. */
export async function readRetainedRelationCleanupCursors(options: QueryOptions = {}): Promise<
  Array<{
    entity_relation: string
    cursor_subject_id: string | null
    cursor_relation_id: string | null
  }>
> {
  const { rows } = await read<RetainedRelationCleanupCursor>(
    `/* readRetainedRelationCleanupCursors */
     SELECT entity_relation, cursor_subject_id, cursor_relation_id
     FROM retained_relation_identity_cleanup_cursors
     ORDER BY entity_relation LIMIT $1`,
    [electedRelationMetadata.length],
    options,
  )
  return rows
}

/** Each elected relation has a separate bounded cursor and transaction. */
export async function cleanupRetainedRelationIdentities(
  pageSize = 1_000,
  keysByTable?: Readonly<Record<string, readonly RetainedRelationIdentityKey[]>>,
  options?: QueryOptions & { ensureCursors?: boolean },
): Promise<RetainedRelationIdentityCleanupPage[]> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1_000) {
    throw new RangeError('Retained relation cleanup page size must be between 1 and 1000')
  }
  const pages: RetainedRelationIdentityCleanupPage[] = []
  for (const metadata of electedRelationMetadata) {
    const keys = keysByTable?.[metadata.table_name]
    if (keysByTable && !keys?.length) continue
    if (keys && keys.length > pageSize)
      throw new RangeError('Scoped retained relation cleanup must fit one page')
    // A scoped tuple is owned by its subject and relation ids; no keys is the global default.
    observeSharedDbScope(
      'cleanupRetainedRelationIdentities',
      sharedDbIdsScope(keys?.flatMap(key => [key.subjectId, key.relationId])),
      undefined,
      options?.query,
    )
    pages.push(
      // oxlint-disable-next-line no-await-in-loop -- each concrete family owns an independent bounded transaction.
      await cleanupRelationFamily(
        metadata.table_name,
        pageSize,
        keys,
        options?.ensureCursors === true,
        options,
      ),
    )
  }
  return pages
}

async function cleanupRelationFamily(
  relationTable: string,
  pageSize: number,
  keys?: readonly RetainedRelationIdentityKey[],
  ensureCursor = false,
  options: QueryOptions = {},
): Promise<RetainedRelationIdentityCleanupPage> {
  const metadata = electedRelationMetadata.find(item => item.table_name === relationTable)!
  // Each elected relation generates its own identity table, impact column and merge mappings.
  const owner = `retained_${metadata.table_name}`
  const targetColumn = getElectedRelationTargetColumn(relationTable)
  // Concrete merge mappings retain old identities until their cache effects are admitted.
  const topicMergeReferenceSql =
    metadata.subject_type === 'topic' || metadata.object_type === 'topic'
      ? `AND NOT EXISTS (
          SELECT 1 FROM ${topicMergeRelationScratchNames(metadata).mappings} merge_work
          WHERE merge_work.old_subject_id = locked.subject_id
            AND merge_work.old_relation_id = locked.id
        )`
      : ''
  if (options.query) return withTransactionOptions(options, cleanup)
  await using transaction = await beginTransaction({ client: options.client })
  const result = await cleanup(transaction)
  await transaction.commit()
  return result

  async function cleanup(query: NonNullable<QueryOptions['query']>) {
    if (!keys || ensureCursor)
      await query(
        `/* ensureRetainedRelationCleanupProgress */
       INSERT INTO retained_relation_identity_cleanup_cursors (entity_relation)
       VALUES ($1) ON CONFLICT (entity_relation) DO NOTHING`,
        [relationTable],
      )
    const cursor = keys
      ? null
      : (
          await query<{
            cursor_subject_id: string | null
            cursor_relation_id: string | null
          }>(
            `/* readRetainedRelationCleanupProgress */
           SELECT cursor_subject_id, cursor_relation_id
           FROM retained_relation_identity_cleanup_cursors
           WHERE entity_relation = $1`,
            [relationTable],
          )
        ).rows[0]
    const { rows: candidates } = keys
      ? await query<{ subject_id: string; id: string }>(
          `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id
           FROM UNNEST($1::uuid[], $2::uuid[]) owned(subject_id, relation_id)
           JOIN LATERAL (
             SELECT subject_id, id FROM ${owner}
             WHERE subject_id = owned.subject_id AND id = owned.relation_id LIMIT 1
           ) candidate ON TRUE
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
          [keys.map(key => key.subjectId), keys.map(key => key.relationId), pageSize + 1],
        )
      : await listRetainedRelationPage(query, relationTable, [
          cursor?.cursor_subject_id ?? NIL_UUID,
          cursor?.cursor_relation_id ?? NIL_UUID,
          pageSize + 1,
        ])
    const page = candidates.slice(0, pageSize)
    const { rowCount } = await query(
      `/* deleteUnreferencedRetainedRelationPage */
     WITH locked AS MATERIALIZED (
       -- lock-reason: prevents: page rollback when DELETE waits for an uncommitted FK reference and then fails ON DELETE RESTRICT; writer: recordDeletedRelationImpacts or a topic-merge mapping insert.
       SELECT owner.subject_id, owner.id FROM ${owner} owner
       JOIN UNNEST($1::uuid[], $2::uuid[]) candidate(subject_id, relation_id)
         ON candidate.subject_id = owner.subject_id AND candidate.relation_id = owner.id
       ORDER BY owner.subject_id, owner.id FOR UPDATE OF owner SKIP LOCKED
     )
     DELETE FROM ${owner} target USING locked
     WHERE target.subject_id = locked.subject_id AND target.id = locked.id
       AND NOT EXISTS (
         SELECT 1 FROM user_deletion_relation_impacts impact
         WHERE impact.subject_id = locked.subject_id AND impact.${targetColumn} = locked.id
       )
       ${topicMergeReferenceSql}`,
      [page.map(item => item.subject_id), page.map(item => item.id)],
    )
    const hasMore = candidates.length > pageSize
    const last = hasMore ? page.at(-1)! : null
    if (!keys)
      await query(
        `/* checkpointRetainedRelationCleanup */
       UPDATE retained_relation_identity_cleanup_cursors
       SET cursor_subject_id = $2, cursor_relation_id = $3
       WHERE entity_relation = $1
         AND cursor_subject_id IS NOT DISTINCT FROM $4::uuid
         AND cursor_relation_id IS NOT DISTINCT FROM $5::uuid`,
        [
          relationTable,
          last?.subject_id ?? null,
          last?.id ?? null,
          cursor?.cursor_subject_id,
          cursor?.cursor_relation_id,
        ],
      )
    return { relationTable, scanned: page.length, deleted: rowCount ?? 0, hasMore }
  }
}
