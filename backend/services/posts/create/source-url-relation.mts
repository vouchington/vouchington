import '@services/urls/register-blocked-hostname-guard'
import '@services/referral-program-link-validations/register-referral-link-guard'
import '../register-post-related-urls-guard.mts'
import { read, write, type TransactionQuery } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import type { PrivateUser } from '@services/users/types'
import { writeEntityRelations } from '@services/entity-relations/write-relations'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { getRelationTypeLimit } from '@services/entity-relations/relation-limits-config'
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
  // Admission is best effort and can be lowered. Use it only to size each page.
  // Descend by relation UUIDv7 so newer links do not extend this post's recovery.
  const pageSize = getRelationTypeLimit('relation__post__related__url')
  if (pageSize === null) throw new Error('Missing post related URL limit')
  const ids: string[] = []
  let beforeId = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
  while (true) {
    // oxlint-disable-next-line no-await-in-loop -- the last relation id determines the next page
    const { rows }: { rows: RelatedUrlRow[] } = await runQuery<RelatedUrlRow>(
      sql`/* getPostRelatedUrlIds */
        SELECT id, object_id
        FROM relation__post__related__url
        WHERE subject_id = ${postId}
          AND deleted_at IS NULL
          AND votes_score_net > 0
          -- The tuple favors the post-scoped index over the global id index. The scalar
          -- bound lets PostgreSQL seek directly to the next id within this post.
          AND id < ${beforeId}::uuid
          AND (subject_id, id) < (${postId}::uuid, ${beforeId}::uuid)
        ORDER BY id DESC
        LIMIT ${pageSize + 1}`,
      options,
    )
    ids.push(...rows.slice(0, pageSize).map(row => row.object_id))
    if (rows.length <= pageSize) return ids
    beforeId = rows[pageSize - 1]!.id
  }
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
