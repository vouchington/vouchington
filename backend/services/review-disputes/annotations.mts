import { createAsyncGeneratorFromCursor, write, read } from '@data-stores/psql'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import { isModerationStaff } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import sql, { type SQLStatement } from 'sql-template-strings'
import assert from 'http-assert'
import { getDisputeAnnotationPostLimit } from './annotation-limits.mts'
import type { PostDisputeAnnotation, PublicPostDisputeAnnotation } from './config.mts'

const ANNOTATION_SELECT = sql`
  id, post_id, review_dispute_id, body_text, created_by_id, removed_at, removed_by_id
`

function viewerCanOpenPost(viewer: PrivateUser | null): SQLStatement {
  return buildDirectPostEligibilityFilter('candidate_post', 'access_post', {
    currentUserId: viewer?.id ?? null,
    isModerationStaff: isModerationStaff(viewer),
  })
}

/** Null when the viewer cannot open the post. Leaves out who on staff wrote the annotation. */
export async function getActiveAnnotationForPost(
  viewer: PrivateUser | null,
  postId: string,
): Promise<PublicPostDisputeAnnotation | null> {
  const { rows } = await read<PublicPostDisputeAnnotation>(
    sql`/* getActiveAnnotationForPost */
    SELECT annotation.id, annotation.post_id, annotation.review_dispute_id, annotation.body_text
    FROM post_dispute_annotations annotation
    JOIN posts candidate_post ON candidate_post.id = annotation.post_id
    JOIN posts access_post
      ON access_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
    WHERE annotation.post_id = ${postId}
      AND annotation.removed_at IS NULL
      AND `
      .append(viewerCanOpenPost(viewer))
      .append(sql` LIMIT 1`),
  )
  return rows[0] ?? null
}

/** Skips posts the viewer cannot open. Leaves out who on staff wrote each annotation. */
export async function getActiveAnnotationsForPosts(
  viewer: PrivateUser | null,
  postIds: string[],
): Promise<PublicPostDisputeAnnotation[]> {
  if (postIds.length === 0) return []
  const query = sql`/* getActiveAnnotationsForPosts */
    SELECT annotation.id, annotation.post_id, annotation.review_dispute_id, annotation.body_text
    FROM post_dispute_annotations annotation
    JOIN posts candidate_post ON candidate_post.id = annotation.post_id
    JOIN posts access_post
      ON access_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
    WHERE annotation.post_id = ANY(${postIds}::uuid[])
      AND annotation.removed_at IS NULL
      AND `
  query.append(viewerCanOpenPost(viewer)).append(sql` ORDER BY annotation.id ASC`)
  const rows: PublicPostDisputeAnnotation[] = []
  for await (const row of createAsyncGeneratorFromCursor<PublicPostDisputeAnnotation>(query, {
    batchSize: getDisputeAnnotationPostLimit(),
    readOnly: true,
  })) {
    rows.push(row)
  }
  return rows
}

export async function removeReviewDisputeAnnotation(
  staffUserId: string,
  annotationId: string,
): Promise<PostDisputeAnnotation> {
  const { rows } = await write<PostDisputeAnnotation>(
    sql`/* removeReviewDisputeAnnotation */
    UPDATE post_dispute_annotations
    SET removed_at = NOW(),
        removed_by_id = ${staffUserId}
    WHERE id = ${annotationId}
      AND removed_at IS NULL
    RETURNING `.append(ANNOTATION_SELECT),
  )
  const updated = rows[0]
  assert(updated, 404, 'Annotation not found or already removed')
  return updated
}
