import { write, type TransactionQuery } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

export type SkippedPostBanEvasionEmbedding = {
  id: string
  first_post_id: string
  created_by_id: string
  community_id: string
  input_sha256: Buffer
}

/** A live earlier post makes this input terminal until that earlier post leaves the scope. */
export async function markSkippedPostBanEvasionEmbeddings(
  rows: SkippedPostBanEvasionEmbedding[],
  options: QueryOptions = {},
): Promise<void> {
  if (rows.length === 0) return
  const ids = [...new Set(rows.flatMap(row => [row.id, row.first_post_id]))]
  await write(
    sql`/* markSkippedPostBanEvasionEmbeddings */
    WITH observed AS MATERIALIZED (
      SELECT id, xmin AS row_version, deleted_at, created_by_id, community_id
      FROM posts WHERE id = ANY(${ids}::uuid[])
    )
    UPDATE posts p
    SET ban_evasion_post_embedding_input_sha256 = skipped.input_sha256
    FROM unnest(${rows.map(row => row.id)}::uuid[], ${rows.map(row => row.first_post_id)}::uuid[],
      ${rows.map(row => row.created_by_id)}::uuid[], ${rows.map(row => row.community_id)}::uuid[],
      ${rows.map(row => row.input_sha256)}::bytea[])
      AS skipped(post_id, first_post_id, user_id, community_id, input_sha256)
    JOIN observed target ON target.id = skipped.post_id
    JOIN observed earlier ON earlier.id = skipped.first_post_id
    WHERE p.id = target.id
      -- A deletion that rearmed this target while UPDATE waited invalidates the earlier-post snapshot.
      AND p.xmin = target.row_version
      AND p.deleted_at IS NULL
      AND p.created_by_id = skipped.user_id
      AND p.community_id = skipped.community_id
      AND p.gemini_embedding_2_embedding IS NOT NULL
      AND p.gemini_embedding_2_embedding_created_at IS NOT NULL
      AND p.gemini_embedding_2_input_sha256 = skipped.input_sha256
      AND p.gemini_embedding_2_content_sha256 = skipped.input_sha256
      AND earlier.id < p.id
      AND earlier.deleted_at IS NULL
      AND earlier.created_by_id = skipped.user_id
      AND earlier.community_id = skipped.community_id
  `,
    options,
  )
}

/** The immediate successor is the only post whose first-post eligibility can change next. */
export async function rearmNextPostBanEvasionEmbedding(
  query: TransactionQuery,
  deletedPostId: string,
): Promise<void> {
  await query(sql`/* rearmNextPostBanEvasionEmbedding */
    WITH deleted_post AS MATERIALIZED (
      SELECT id, created_by_id, community_id
      FROM posts
      WHERE id = ${deletedPostId}::uuid
        AND deleted_at IS NOT NULL
        AND created_by_id IS NOT NULL
        AND community_id IS NOT NULL
    ), successor AS MATERIALIZED (
      SELECT next_post.id
      FROM deleted_post
      JOIN LATERAL (
        SELECT p.id
        FROM posts p
        WHERE p.id > deleted_post.id
          AND p.created_by_id = deleted_post.created_by_id
          AND p.community_id = deleted_post.community_id
          AND p.deleted_at IS NULL
        ORDER BY p.id
        LIMIT 1
      ) next_post ON true
    )
    UPDATE posts p
    -- Clear even a snapshot NULL so a concurrent marker cannot survive this deletion.
    SET ban_evasion_post_embedding_input_sha256 = NULL
    FROM successor
    WHERE p.id = successor.id
      AND p.deleted_at IS NULL
  `)
}

export async function markEnqueuedPostBanEvasionEmbeddings(
  rows: Array<{ post_id: string; input_sha256: Buffer }>,
): Promise<void> {
  const postIds = rows.map(row => row.post_id)
  const inputSha256s = rows.map(row => row.input_sha256)

  await write(
    sql`/* markEnqueuedPostBanEvasionEmbeddings */
    UPDATE posts p
    SET ban_evasion_post_embedding_input_sha256 = enqueued.input_sha256
    FROM unnest(${postIds}::uuid[], ${inputSha256s}::bytea[]) AS enqueued(post_id, input_sha256)
    WHERE p.id = enqueued.post_id
      -- Semantically redundant with p.id = enqueued.post_id; kept only to steer the planner onto posts_pkey.
      AND p.id = ANY(${postIds}::uuid[])
      AND p.gemini_embedding_2_input_sha256 = enqueued.input_sha256
      AND p.gemini_embedding_2_content_sha256 = enqueued.input_sha256
  `,
  )
}
