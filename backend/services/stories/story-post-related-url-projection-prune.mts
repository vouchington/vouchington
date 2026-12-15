import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql/types'
import { recordPostRelatedUrlPublicationChanges } from '@services/entity-relations/post-topic-publication'
import { relationLimitsMaxValues } from '@services/entity-relations/relation-limits-config'
import type { ProjectionWork } from './story-post-related-url-projection-types.mts'

/**
 * Removes this post's projected related URLs that are outside the admitted prefix.
 * The active-set removal sets deleted_at because votes and the mutation fence reference the row.
 * One pass reads this post's live story-teller rows. The write guard keeps that set at or under
 * the hard maximum. Hand-added rows and mutation fences stay.
 */
export async function pruneStoryPostRelatedUrlsOutsidePrefix(
  query: TransactionQuery,
  work: ProjectionWork,
  storyTellerId: string,
  admittedUrlIds: readonly string[],
): Promise<{ ok: true; pruned: boolean } | { ok: false }> {
  assert.ok(
    admittedUrlIds.length <= relationLimitsMaxValues.post_related_url,
    `post_related_url admitted prefix has ${admittedUrlIds.length} URL ids; relationLimitsMaxValues.post_related_url is ${relationLimitsMaxValues.post_related_url}`,
  )
  const { rows } = await query<{ id: string }>(
    `/* pruneStoryPostRelatedUrlsOutsidePrefix */
      WITH outsiders AS (
        SELECT id
        FROM relation__post__related__url
        WHERE subject_id = $1 AND deleted_at IS NULL AND created_by_id = $2
          AND NOT (object_id = ANY(SELECT unnest($3::uuid[])))
        LIMIT $6
      )
      UPDATE relation__post__related__url AS relation
      SET deleted_at = CURRENT_TIMESTAMP, deleted_by_id = $2
      WHERE relation.id = ANY(ARRAY(SELECT id FROM outsiders))
        AND relation.subject_id = $1
        AND relation.deleted_at IS NULL
        AND relation.created_by_id = $2
        AND $3::uuid[] IS NOT NULL
        AND NOT (relation.object_id = ANY(SELECT unnest($3::uuid[])))
        AND NOT EXISTS (
          SELECT 1
          FROM story_post_related_url_projection_relation_mutations mutation
          WHERE mutation.post_id = relation.subject_id
            AND mutation.generation = $4
            AND mutation.relation_id = relation.id
        )
        AND EXISTS (
          SELECT 1
          FROM story_post_related_url_projection_jobs job
          WHERE job.post_id = relation.subject_id
            AND job.generation = $4
            AND job.lease_token = $5
            AND job.lease_expires_at > clock_timestamp()
        )
      RETURNING relation.id`,
    [
      work.post_id,
      storyTellerId,
      admittedUrlIds,
      work.generation,
      work.lease_token,
      relationLimitsMaxValues.post_related_url,
    ],
  )
  if (rows.length === 0) return { ok: true, pruned: false }

  // A manual confirmation may commit while the UPDATE waits on its relation row.
  const { rows: confirmations } = await query<{ confirmed: boolean }>(
    `/* verifyStoryPostRelatedUrlPrune */
      SELECT EXISTS (
        SELECT 1 FROM story_post_related_url_projection_relation_mutations
        WHERE post_id = $1 AND generation = $2 AND relation_id = ANY($3::uuid[])
      ) AS confirmed`,
    [work.post_id, work.generation, rows.map(row => row.id)],
  )
  if (confirmations[0]?.confirmed) return { ok: false }

  await recordPostRelatedUrlPublicationChanges(query, [work.post_id])
  return { ok: true, pruned: true }
}
