import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type NudgeSignals = {
  has_posted: boolean
  follows_users: boolean
  follows_topics: boolean
}

/**
 * Whether the user has done each thing a feed nudge card asks for. Each arm stops at its first
 * row, so the cost never grows with the user's post or follow totals.
 */
export async function getNudgeSignals(currentUserId: string): Promise<NudgeSignals> {
  // One literal post_type per arm lets each arm prove its partial author index.
  const { rows } = await read<NudgeSignals>(sql`/* getNudgeSignals */
    -- cross-partition: the first own post of each type can sit in any id range
    SELECT
      (
        EXISTS (
          SELECT 1 FROM posts
          WHERE created_by_id = ${currentUserId}
            AND post_type = 'review'
            AND deleted_at IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM posts
          WHERE created_by_id = ${currentUserId}
            AND post_type = 'discussion'
            AND deleted_at IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM posts
          WHERE created_by_id = ${currentUserId}
            AND post_type = 'comment'
            AND deleted_at IS NULL
        )
      ) AS has_posted,
      EXISTS (
        SELECT 1 FROM relation__user__follow__user
        WHERE subject_id = ${currentUserId}
          AND deleted_at IS NULL
      ) AS follows_users,
      EXISTS (
        SELECT 1 FROM relation__user__follow__topic
        WHERE subject_id = ${currentUserId}
          AND deleted_at IS NULL
      ) AS follows_topics
  `)
  const [row] = rows
  if (!row) throw new Error('getNudgeSignals returned no row')
  return {
    has_posted: row.has_posted,
    follows_users: row.follows_users,
    follows_topics: row.follows_topics,
  }
}
