import { write, type QueryOptions } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export async function resolveExperienceSeries(
  currentUserId: string,
  anchorId: string,
  subjectIndividualId: string | null,
  isAnonymous: boolean,
  options: QueryOptions,
): Promise<string> {
  // lock-reason: prevents: concurrent first follow-ups splitting one anchor into two series,
  // or deletion/anonymity edits racing the membership write; writer: post updates and follow-ups.
  const {
    rows: [anchor],
  } = await write<{
    experience_series_id: string | null
    is_anonymous: boolean
    subject_individual_id: string | null
  }>(
    sql`/* resolveExperienceSeries.anchor */
    SELECT p.experience_series_id, p.is_anonymous, e.subject_individual_id
    FROM posts p JOIN experiences e ON e.post_id = p.id
    LEFT JOIN experience_series series ON series.id = p.experience_series_id
    WHERE p.id = ${anchorId} AND p.created_by_id = ${currentUserId}
      AND p.post_type = 'experience' AND p.deleted_at IS NULL AND p.archived_at IS NULL
      AND (series.id IS NULL OR (series.author_user_id = p.created_by_id
        AND series.is_anonymous = p.is_anonymous
        AND series.subject_individual_id IS NOT DISTINCT FROM e.subject_individual_id))
    FOR NO KEY UPDATE OF p
  `,
    options,
  )
  assert(anchor, 404, 'Experience not found')
  assert(
    anchor.is_anonymous === isAnonymous && anchor.subject_individual_id === subjectIndividualId,
    422,
    'Follow-ups must keep the same subject and anonymity',
  )
  if (anchor.experience_series_id) return anchor.experience_series_id

  const {
    rows: [membership],
  } = await write<{ experience_series_id: string }>(
    sql`
    /* resolveExperienceSeries.start */
    WITH series AS (
      INSERT INTO experience_series (id, author_user_id, subject_individual_id, is_anonymous)
      VALUES (${anchorId}, ${currentUserId}, ${subjectIndividualId}, ${isAnonymous})
      RETURNING id
    )
    UPDATE posts SET experience_series_id = series.id FROM series
    WHERE posts.id = ${anchorId}
    RETURNING posts.experience_series_id
  `,
    options,
  )
  return membership.experience_series_id
}
