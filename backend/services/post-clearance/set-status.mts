import type { QueryOptions, TransactionQuery } from '@data-stores/psql'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { reviveClassifierRunRequests } from '@services/classifier-run-revival'
import { MODERATION_SYSTEM_USERNAME } from '@services/users/constants'
import {
  admitAutomatedPostModeration,
  ensureCurrentPostModerationVersion,
} from './moderation-ledger.mts'
import { recordPostClearancePublicationChange } from './publication-change.mts'
import { CLEARANCE_CHANGE_TYPES } from './status-constants.mts'
import { runPostClearanceTransaction } from './status-transaction.mts'
import type { ClearanceStatus } from './types.mts'

export interface ClearanceDecisionContext {
  reasonCode?: string
  privateNote?: string
  platformOverride?: boolean
  /** Moderation report this staff decision resolves; recorded on the moderation log entry. */
  reportId?: string
  isCreationModerationBypass?: boolean
}

export interface ClearanceCompensationMetadata extends Record<string, unknown> {
  reason: string
  compensates_clearance_version: string
  restores_clearance_version: string | null
}

interface PostClearanceChange {
  id: string
  community_id: string | null
  entered_rejection: boolean
}

export async function setPostClearanceStatus(
  postId: string,
  status: ClearanceStatus,
  updatedById?: string | null,
  options?: QueryOptions,
  metadata: Record<string, unknown> = {},
  decision: ClearanceDecisionContext = {},
): Promise<PostClearanceChange | null> {
  return writePostClearanceStatus(postId, status, updatedById, options, metadata, decision, false)
}

export async function restorePostClearanceStatus(
  postId: string,
  status: ClearanceStatus,
  changedById: string | null,
  options: QueryOptions,
  metadata: ClearanceCompensationMetadata,
  decision: ClearanceDecisionContext = {},
): Promise<PostClearanceChange | null> {
  return writePostClearanceStatus(postId, status, changedById, options, metadata, decision, true)
}

async function writePostClearanceStatus(
  postId: string,
  status: ClearanceStatus,
  updatedById: string | null | undefined,
  options: QueryOptions | undefined,
  metadata: Record<string, unknown>,
  decision: ClearanceDecisionContext,
  isCompensation: boolean,
): Promise<PostClearanceChange | null> {
  if (decision.platformOverride && !decision.reasonCode) {
    throw new Error('Platform clearance overrides require a reason code')
  }
  if (decision.privateNote && !decision.platformOverride) {
    throw new Error('Private clearance notes are only allowed on platform overrides')
  }
  const changeType = CLEARANCE_CHANGE_TYPES[status]
  const transactionOptions = options ?? {}
  const run = async (query: TransactionQuery) => {
    if (decision.platformOverride) {
      await ensureCurrentPostModerationVersion(postId, { query })
    }
    const { rows } = await query<
      PostClearanceChange & {
        input_sha256: Buffer
      }
    >(
      `/* setPostClearanceStatus */
      WITH inserted_change AS (
        INSERT INTO post_clearance_changes (
          post_id, change_type, changed_by_id, public_reason_code, private_note,
          is_platform_override, platform_override_clearance_version, metadata,
          is_creation_moderation_bypass, moderation_transparency_categories
        )
        SELECT p.id, $2::post_clearance_change_types, $3, $6, $7, $8,
          CASE WHEN $8::boolean THEN p.clearance_version + 1 ELSE NULL END,
          $5::jsonb, $10::boolean,
          CASE WHEN $9 IS NOT TRUE
              AND $2::post_clearance_change_types = 'reject' AND actor.username = $4
            THEN ARRAY['post_clearance_reject']::moderation_transparency_categories[] ELSE '{}'::moderation_transparency_categories[] END
        FROM posts p
        LEFT JOIN users actor ON actor.id = $3
        WHERE p.id = $1
        RETURNING id, post_id, change_type, created_at, changed_by_id, public_reason_code, is_platform_override
      ),
      staff_disposition AS (
        INSERT INTO post_moderation_dispositions (
          version_id, source, disposition, reason_code, evidence, actor_user_id
        )
        SELECT version.id, 'staff'::post_moderation_sources,
          CASE inserted_change.change_type
            WHEN 'approve' THEN 'pass'::post_moderation_disposition_types
            WHEN 'reject' THEN 'reject'::post_moderation_disposition_types
            ELSE 'review'::post_moderation_disposition_types
          END,
          $6, jsonb_build_object('is_platform_override', true), $3
        FROM inserted_change
        JOIN posts post ON post.id = inserted_change.post_id
        JOIN post_moderation_versions version
          ON version.post_id = post.id
         AND version.content_sha256 = post.llm_moderation_content_sha256
        WHERE $8 IS TRUE
          AND $9 IS NOT TRUE
          AND $3 IS NOT NULL
          AND inserted_change.change_type <> 'reset_to_pending'
        RETURNING id
      )
      UPDATE posts
      SET clearance_version = posts.clearance_version + 1,
        clearance_changed_at = inserted_change.created_at,
        clearance_changed_by_id = inserted_change.changed_by_id,
        clearance_public_reason_code = inserted_change.public_reason_code,
        clearance_is_platform_override = inserted_change.is_platform_override,
        has_creation_moderation_bypass = has_creation_moderation_bypass OR $10::boolean,
        approved_at = CASE WHEN inserted_change.change_type = 'approve'
          THEN inserted_change.created_at ELSE NULL END,
        rejected_at = CASE WHEN inserted_change.change_type = 'reject'
          THEN inserted_change.created_at ELSE NULL END,
        in_review_at = CASE WHEN inserted_change.change_type = 'mark_in_review'
          THEN inserted_change.created_at ELSE NULL END,
        updated_by_id = CASE WHEN $9 IS TRUE THEN updated_by_id
          ELSE COALESCE($3, updated_by_id) END
      FROM inserted_change
      WHERE posts.id = inserted_change.post_id
      RETURNING inserted_change.id, posts.community_id,
        old.rejected_at IS NULL AND new.rejected_at IS NOT NULL AS entered_rejection,
        posts.llm_moderation_content_sha256 AS input_sha256`,
      [
        postId,
        changeType,
        updatedById ?? null,
        MODERATION_SYSTEM_USERNAME,
        JSON.stringify(metadata),
        decision.reasonCode ?? null,
        decision.privateNote ?? null,
        decision.platformOverride ?? false,
        isCompensation,
        decision.isCreationModerationBypass ?? false,
      ],
    )
    const row = rows[0]
    if (!row) return null
    if (status === 'approved') {
      // The sweep retires a request while its post is not approved; approving it again at the same
      // content returns those requests to the sweep. This only revives, so a post that was never
      // requested (one approved at creation, whose C6 request `processPostCreated` writes) gets none.
      await reviveClassifierRunRequests(query, {
        subject: { postId, rssFeedItemId: null },
        inputSha256: row.input_sha256,
      })
    }
    await recordPostClearancePublicationChange(query, postId, row.community_id)
    return { id: row.id, community_id: row.community_id, entered_rejection: row.entered_rejection }
  }
  const change = await runPostClearanceTransaction(transactionOptions, run)
  const ownsCommit = !transactionOptions.query && !transactionOptions.client
  if (change && ownsCommit) void enqueueRefreshTopHashtags()
  if (change && ownsCommit && decision.platformOverride) await admitAutomatedPostModeration(postId)
  return change
}
