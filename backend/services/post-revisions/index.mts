import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

type RevisionType = 'create' | 'update' | 'delete'

type FieldChange = {
  before: unknown
  after: unknown
}

export type PostRevisionChanges = Record<string, FieldChange>

const POST_TRACKED_FIELDS = [
  'title',
  'markdown',
  'ai_summary_markdown',
  'broadcast',
  'privacy',
  'is_anonymous',
  'structured_data',
  'experience_template_key',
  'declared_language',
  'deleted_at',
  'archived_at',
] as const

type PostRevision = {
  id: string
  post_id: string
  revision_type: RevisionType
  revised_by_id: string | null
  changes: PostRevisionChanges
  created_at: Date
}

export async function createPostRevision(
  postId: string,
  revisionType: RevisionType,
  changes: PostRevisionChanges,
  revisedById: string | null,
  options?: QueryOptions,
): Promise<PostRevision> {
  const {
    rows: [row],
  } = await write<PostRevision>(
    sql`/* createPostRevision */
    INSERT INTO post_revisions (post_id, revision_type, revised_by_id, changes)
    VALUES (${postId}, ${revisionType}, ${revisedById}, ${JSON.stringify(changes)})
    RETURNING id, post_id, revision_type, revised_by_id, changes, created_at`,
    options,
  )
  return row
}

/** Record system updates for one bounded page in the caller's transaction. */
export async function createPostRevisions(
  transaction: TransactionQuery,
  revisions: readonly { postId: string; changes: PostRevisionChanges }[],
): Promise<void> {
  if (!revisions.length) return
  const ids = revisions.map(row => row.postId)
  const changes = revisions.map(row => JSON.stringify(row.changes))
  await transaction(sql`/* processImageDeletionPage:revisions */
    INSERT INTO post_revisions (post_id, revision_type, revised_by_id, changes)
    SELECT id, 'update', NULL, changes FROM unnest(${ids}::uuid[], ${changes}::jsonb[]) AS input(id, changes)`)
}

export function computePostChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): PostRevisionChanges {
  const changes: PostRevisionChanges = {}
  for (const field of POST_TRACKED_FIELDS) {
    const beforeVal = before?.[field] ?? null
    const afterVal = after?.[field] ?? null
    if (JSON.stringify(beforeVal) !== JSON.stringify(afterVal)) {
      changes[field] = { before: beforeVal, after: afterVal }
    }
  }
  return changes
}

/** Records the reversal of a committed edit without erasing its immutable revision. */
export async function compensatePostRevision(
  postId: string,
  revisionId: string,
  options: QueryOptions,
): Promise<void> {
  const { rows } = await write<PostRevision>(
    sql`/* compensatePostRevision */
    SELECT changes
    FROM post_revisions
    WHERE id = ${revisionId} AND post_id = ${postId}
  `,
    options,
  )
  const revision = rows[0]
  if (!revision) return
  const changes = Object.fromEntries(
    Object.entries(revision.changes).map(([field, change]) => [
      field,
      { before: change.after, after: change.before },
    ]),
  )
  await createPostRevision(postId, 'update', changes, null, options)
}
