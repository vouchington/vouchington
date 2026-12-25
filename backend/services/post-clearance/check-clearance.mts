import { beginTransaction } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { enqueueBulkClassifierRunDispatchers } from '@queues/ai-agents/enqueues/classifier-run'
import { requestClassifierRuns } from '@services/classifier-runs'
import { invalidate } from '@services/entity-cache/invalidate'
import { recordModeratorAction } from '@services/moderator-actions'
import { recordPostPublicationChange } from '@services/post-publication'
import { getModerationSystemUserId } from '@services/users/system-users'
import { POST_CLASSIFIER_SYSTEM_USERNAME } from '@voucha/types/entities/post-classifier'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import { TAGGING_CLASSIFIER_SLUG } from '@voucha/types/entities/tagging-classifier'

/** Run on an approved post through the shared classifier-run lifecycle: C5 and C6 (tagging). */
const APPROVAL_CLASSIFIER_SLUGS = [
  POST_CLASSIFIER_SYSTEM_USERNAME,
  TAGGING_CLASSIFIER_SLUG,
] as const

/** Projects the current moderation version into the coarse post lifecycle. */
export async function checkPostClearance(postId: string): Promise<void> {
  await projectPostClearance(postId, null)
}

/**
 * `null` is a live check of the current content. A content hash is a replay after an edit returned
 * to checked content: it decides only a pending post still on the content the caller processed.
 */
export async function projectPostClearance(postId: string, replaySha: Buffer | null) {
  const moderationSystemUserId = await getModerationSystemUserId()
  await using transaction = await beginTransaction()
  const updatedRows = await applyClearanceDecision(
    transaction,
    postId,
    moderationSystemUserId,
    replaySha,
  )
  await transaction.commit()

  const row = updatedRows[0]
  if (row) await invalidate.posts(postId)
  if (row?.clearance_status === 'approved') {
    // The durable request, written in the approval transaction, is what the sweep recovers from; this
    // enqueue only makes the first attempt prompt.
    await enqueueBulkClassifierRunDispatchers(
      APPROVAL_CLASSIFIER_SLUGS.map(classifier => ({ classifier, postId, rssFeedItemId: null })),
    )
  }
}

async function applyClearanceDecision(
  query: TransactionQuery,
  postId: string,
  moderationSystemUserId: string,
  replaySha: Buffer | null,
) {
  const { rows: updatedRows } = await query<{
    clearance_status: 'approved' | 'rejected' | 'in_review'
    community_id: string | null
    input_sha256: Buffer
  }>(
    `/* checkPostClearance */
      WITH current_version AS (
        SELECT version.id AS version_id, post.id AS post_id,
          post.clearance_is_platform_override AS is_platform_override,
          post.approved_at, post.rejected_at, post.in_review_at, post.clearance_version
        FROM posts post
        JOIN post_moderation_versions version
          ON version.post_id = post.id
         AND version.content_sha256 = post.llm_moderation_content_sha256
         AND version.policy_revision = $3
        WHERE post.id = $1
          AND post.deleted_at IS NULL
          AND post.llm_moderation_content_sha256 = COALESCE($4::bytea, post.llm_moderation_content_sha256)
        -- lock-reason: prevents: recording a clearance decision for content or an override that changed mid-check; writer: post edits and moderation clearance decisions.
        FOR NO KEY UPDATE OF post
      ),
      latest_dispositions AS (
        SELECT DISTINCT ON (disposition.source)
          disposition.source, disposition.disposition, disposition.reason_code,
          disposition.actor_user_id
        FROM post_moderation_dispositions disposition
        JOIN current_version ON current_version.version_id = disposition.version_id
        WHERE disposition.source IN ('openai_omni', 'spam_detection', 'staff')
        ORDER BY disposition.source, disposition.id DESC
      ),
      decision AS (
        SELECT current_version.post_id,
          CASE
            WHEN bool_or(latest_dispositions.source = 'openai_omni'
              AND latest_dispositions.disposition = 'reject'
              AND latest_dispositions.reason_code = 'sexual_minors')
              THEN 'reject'::post_clearance_change_types
            WHEN bool_or(latest_dispositions.disposition IN ('review', 'reject', 'incomplete'))
              THEN 'mark_in_review'::post_clearance_change_types
            WHEN bool_and(latest_dispositions.disposition = 'pass')
              THEN 'approve'::post_clearance_change_types
          END AS change_type,
          CASE
            WHEN bool_or(latest_dispositions.source = 'openai_omni'
              AND latest_dispositions.disposition = 'reject'
              AND latest_dispositions.reason_code = 'sexual_minors')
              THEN 'deterministic_policy_block'
            WHEN bool_or(latest_dispositions.disposition = 'incomplete') THEN 'automation_unavailable'
            WHEN bool_or(latest_dispositions.disposition = 'review'
              OR latest_dispositions.source = 'staff') THEN 'moderation_review_required'
            ELSE NULL
          END AS public_reason_code,
          array_agg(latest_dispositions.source::text ORDER BY latest_dispositions.source)
            FILTER (WHERE latest_dispositions.disposition IN ('review', 'reject')
              AND latest_dispositions.source <> 'staff') AS signal_sources,
          (array_agg(latest_dispositions.actor_user_id)
            FILTER (WHERE latest_dispositions.source = 'staff'))[1] AS staff_user_id
        FROM current_version
        JOIN latest_dispositions ON true
        WHERE current_version.is_platform_override IS NOT TRUE
          -- A staff approval leaves automatic results to decide; a staff rejection or hold stands.
          -- Neither acts on an approved post: a later approval, such as an appeal, replaced it.
          AND NOT (latest_dispositions.source = 'staff' AND (latest_dispositions.disposition = 'pass' OR current_version.approved_at IS NOT NULL))
        GROUP BY current_version.post_id
        HAVING count(*) FILTER (WHERE latest_dispositions.source <> 'staff') = 2
          OR bool_or(latest_dispositions.source = 'staff')
      ),
      changed_decision AS (
        SELECT decision.post_id, change_type, public_reason_code, signal_sources, clearance_version,
          -- A sexual_minors rejection is the automatic decision, whatever staff had said.
          CASE WHEN decision.change_type <> 'reject' THEN decision.staff_user_id END AS staff_user_id
        FROM decision
        JOIN current_version post ON post.post_id = decision.post_id -- the locked row, not a snapshot
        WHERE ((decision.change_type = 'approve' AND post.approved_at IS NULL
            AND post.rejected_at IS NULL AND post.in_review_at IS NULL)
          OR (decision.change_type = 'reject' AND post.rejected_at IS NULL
            AND post.in_review_at IS NULL)
          OR (decision.change_type = 'mark_in_review' AND post.in_review_at IS NULL
            AND post.rejected_at IS NULL))
          -- A replay after an edit decides only a pending post.
          AND ($4::bytea IS NULL OR (post.approved_at IS NULL AND post.rejected_at IS NULL AND post.in_review_at IS NULL))
      ),
      inserted_change AS (
        INSERT INTO post_clearance_changes (
          post_id, change_type, changed_by_id, public_reason_code, is_platform_override,
          platform_override_clearance_version, metadata, moderation_transparency_categories
        )
        SELECT post_id, change_type, COALESCE(staff_user_id, $2), public_reason_code,
          staff_user_id IS NOT NULL,
          CASE WHEN staff_user_id IS NOT NULL THEN clearance_version + 1 END,
          jsonb_build_object('moderation_version_policy_revision', $3),
          CASE WHEN change_type = 'reject'
            THEN COALESCE(signal_sources::moderation_transparency_categories[], '{}'::moderation_transparency_categories[]) ELSE '{}'::moderation_transparency_categories[] END
        FROM changed_decision
        RETURNING id, post_id, change_type, created_at, changed_by_id, public_reason_code,
          is_platform_override
      )
      UPDATE posts
      SET clearance_version = posts.clearance_version + 1,
        clearance_changed_at = inserted_change.created_at,
        clearance_changed_by_id = inserted_change.changed_by_id,
        clearance_public_reason_code = inserted_change.public_reason_code,
        clearance_is_platform_override = inserted_change.is_platform_override,
        approved_at = CASE WHEN inserted_change.change_type = 'approve'
          THEN inserted_change.created_at ELSE NULL END,
        rejected_at = CASE WHEN inserted_change.change_type = 'reject'
          THEN inserted_change.created_at ELSE NULL END,
        in_review_at = CASE WHEN inserted_change.change_type = 'mark_in_review'
          THEN inserted_change.created_at ELSE NULL END
      FROM inserted_change
      WHERE posts.id = inserted_change.post_id
      RETURNING posts.community_id, posts.llm_moderation_content_sha256 AS input_sha256,
        CASE
          WHEN inserted_change.change_type = 'approve' THEN 'approved'
          WHEN inserted_change.change_type = 'reject' THEN 'rejected'
          ELSE 'in_review'
        END AS clearance_status`,
    [postId, moderationSystemUserId, POST_MODERATION_POLICY_REVISION, replaySha],
  )
  const updated = updatedRows[0]
  if (updated?.clearance_status === 'rejected') {
    await recordModeratorAction(
      moderationSystemUserId,
      { actionType: 'reject', postId, communityId: updated.community_id },
      { query },
    )
  }
  if (updated?.clearance_status === 'approved') {
    // Independent of any classifier configuration, so a missing or unresolvable configuration can
    // never block approval and the sweep can still recover the subject.
    await requestClassifierRuns(query, {
      subject: { postId, rssFeedItemId: null },
      inputSha256: updated.input_sha256,
      classifierSlugs: APPROVAL_CLASSIFIER_SLUGS,
    })
  }
  if (updated) {
    await recordPostPublicationChange(query, {
      scope: { type: 'post', postId },
      reason: 'post_clearance_changed',
      footprint: { priorCommunityId: updated.community_id ?? undefined },
    })
  }
  return updatedRows
}
