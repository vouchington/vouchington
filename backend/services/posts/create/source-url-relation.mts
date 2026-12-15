import '@services/urls/register-blocked-hostname-guard'
import '@services/referral-program-link-validations/register-referral-link-guard'
import '../register-post-related-urls-guard.mts'
import { read, write, type TransactionQuery } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import type { PrivateUser } from '@services/users/types'
import { writeEntityRelations } from '@services/entity-relations/write-relations'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import {
  getRelationTypeLimit,
  relationLimitsMaxValues,
} from '@services/entity-relations/relation-limits-config'
import sql from 'sql-template-strings'

export async function getPostRecoverySourceUrlIds(
  postId: string,
  options: QueryOptions = {},
): Promise<string[]> {
  const runQuery = options.readOnly === false ? write : read
  const { rows } = await runQuery<{ creation_source_url_id: string | null }>(
    sql`/* getPostRecoverySourceUrlIds */
      SELECT creation_source_url_id
      FROM posts
      WHERE id = ${postId}
      LIMIT 1`,
    options,
  )
  const creationSourceUrlId = rows[0]?.creation_source_url_id
  return creationSourceUrlId ? [creationSourceUrlId] : []
}

type RelatedUrlRow = { id: string; object_id: string }

export async function getPostRelatedUrlIds(
  postId: string,
  options: QueryOptions = {},
): Promise<string[]> {
  const runQuery = options.readOnly === false ? write : read
  // Admission is best effort. A lowered limit or concurrent writers can leave more than
  // one page. Walk newest first so newly created relations cannot extend the walk.
  const pageSize = getRelationTypeLimit('relation__post__related__url')
  if (pageSize === null) throw new Error('Missing post related URL limit')
  const readPage = (cursor: string | null, limit: number) =>
    runQuery<RelatedUrlRow>(
      sql`/* getPostRelatedUrlIds */
        SELECT id, object_id
        FROM relation__post__related__url
        WHERE subject_id = ${postId}
          AND deleted_at IS NULL
          AND votes_score_net > 0
          AND (${cursor}::uuid IS NULL OR id < ${cursor}::uuid)
        ORDER BY id DESC
        LIMIT ${limit + 1}`,
      options,
    )

  const { rows } = await readPage(null, pageSize)
  if (rows.length <= pageSize) return rows.map(row => row.object_id)

  // Read overflow in one more call even if admission has dropped to one. Allow a full
  // extra admission window for overlapping writers and never acknowledge a partial set.
  const remaining = 2 * relationLimitsMaxValues.post_related_url - pageSize
  const first = rows.slice(0, pageSize)
  const { rows: overflow } = await readPage(first[pageSize - 1]!.id, remaining)
  if (overflow.length > remaining)
    throw new Error('Post related URL recovery exceeded its row budget')
  return [...first, ...overflow].map(row => row.object_id)
}

export async function persistPostSourceUrlRelation(
  query: TransactionQuery,
  creator: PrivateUser,
  postId: string,
  sourceUrlId: string | undefined,
): Promise<void> {
  if (!sourceUrlId) return
  const relation = getEntityRelationMetadataOrThrow({
    subjectType: 'post',
    objectType: 'url',
    predicate: 'related',
  })
  await writeEntityRelations(
    relation,
    creator,
    [{ subject: { id: postId }, object: { id: sourceUrlId } }],
    // URL persistence assessed provider policy before locks and rechecked local policy under ownership.
    { query, skipBlockedHostnameGuard: true },
  )
}
