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
  const {
    rows: [anchor],
  } = await write<{
    is_anonymous: boolean
    subject_individual_id: string | null
  }>(
    sql`/* resolveExperienceSeries.anchor */
    SELECT p.is_anonymous, e.subject_individual_id
    FROM posts p JOIN experiences e ON e.post_id = p.id
    WHERE p.id = ${anchorId} AND p.created_by_id = ${currentUserId}
      AND p.post_type = 'experience' AND p.deleted_at IS NULL AND p.archived_at IS NULL
      AND p.experience_series_id IS NULL
      AND e.subject_individual_id IS NOT NULL
    -- lock-reason: prevents: duplicate series or inconsistent membership; writer: follow-ups and post deletion or anonymity edits.
    FOR NO KEY UPDATE OF p
  `,
    options,
  )
  if (!anchor) {
    // A concurrent initializer may have set the membership while the lock query waited.
    const {
      rows: [series],
    } = await write<{
      id: string
    }>(
      sql`/* resolveExperienceSeries.existing */
      SELECT series.id
      FROM posts p
      JOIN experience_series series ON series.id = p.experience_series_id
      WHERE p.id = ${anchorId} AND p.created_by_id = ${currentUserId}
        AND p.post_type = 'experience' AND p.deleted_at IS NULL AND p.archived_at IS NULL
        AND series.author_user_id = p.created_by_id
        AND series.is_anonymous = p.is_anonymous
      -- lock-reason: prevents: retirement draining bookmarks while a follow-up joins; writer: series cleanup.
      FOR KEY SHARE OF series
    `,
      options,
    )
    assert(series, 404, 'Experience not found')
    // After waiting for retention, recheck membership in a fresh snapshot while holding the lock.
    const {
      rows: [currentAnchor],
    } = await write<{ is_anonymous: boolean; subject_individual_id: string }>(
      sql`/* resolveExperienceSeries.recheckAnchor */
      SELECT p.is_anonymous, e.subject_individual_id
      FROM posts p JOIN experiences e ON e.post_id = p.id
      WHERE p.id = ${anchorId} AND p.experience_series_id = ${series.id}
        AND p.deleted_at IS NULL AND p.archived_at IS NULL
        AND e.subject_individual_id IS NOT NULL
      LIMIT 1
    `,
      options,
    )
    assert(currentAnchor, 404, 'Experience not found')
    assertSeriesDetails(currentAnchor, isAnonymous, subjectIndividualId)
    return series.id
  }
  assertSeriesDetails(anchor, isAnonymous, subjectIndividualId)

  const {
    rows: [membership],
  } = await write<{ experience_series_id: string }>(
    sql`
    /* resolveExperienceSeries.start */
    WITH series AS (
      INSERT INTO experience_series (id, author_user_id, is_anonymous)
      VALUES (${anchorId}, ${currentUserId}, ${isAnonymous})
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

function assertSeriesDetails(
  series: { is_anonymous: boolean; subject_individual_id: string | null },
  isAnonymous: boolean,
  subjectIndividualId: string | null,
) {
  assert(
    series.is_anonymous === isAnonymous && series.subject_individual_id === subjectIndividualId,
    422,
    'Follow-ups must keep the same subject and anonymity',
  )
}
