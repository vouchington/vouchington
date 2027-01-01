import { write, read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import type { ModerationAppeal } from '@voucha/types/entities/moderation-appeal'
import { openOrGetOpenCase } from './_moderation-case-support.mts'

type InsertTestModerationAppealOptions =
  | {
      appellantId: string
      userWarningId: string
      userSuspensionId?: never
      communityId?: string | null
      appealReason?: string
      publicResponse?: string | null
      createdAt?: Date
    }
  | {
      appellantId: string
      userWarningId?: never
      userSuspensionId: string
      communityId?: string | null
      appealReason?: string
      publicResponse?: string | null
      createdAt?: Date
    }

export async function insertTestModerationAppeal(
  options: InsertTestModerationAppealOptions,
): Promise<ModerationAppeal> {
  const communityId = options.communityId ?? null
  const appealReason = options.appealReason ?? 'Test appeal reason'
  const publicResponse = options.publicResponse ?? null
  const appealId = options.createdAt ? uuidv7({ msecs: options.createdAt.getTime() }) : null

  let caseId: string
  if (options.userWarningId) {
    const { rows: warnRows } = await read<{ case_id: string }>(
      sql`/* insertTestModerationAppeal:caseId */
      SELECT case_id FROM user_warnings WHERE id = ${options.userWarningId}::uuid LIMIT 1
    `,
    )
    caseId =
      warnRows[0]?.case_id ??
      (await openOrGetOpenCase({ entityType: 'user', entityId: options.appellantId }))
  } else {
    caseId = await openOrGetOpenCase({ entityType: 'user', entityId: options.appellantId })
  }

  const userWarningId = options.userWarningId ?? null
  const userSuspensionId = options.userSuspensionId ?? null

  // Mirror the two-step CTE from createModerationAppeal in services/moderation-appeals/create.mts,
  // omitting the AI-resolution enqueue that is only appropriate for production code paths.
  const { rows } = await write<ModerationAppeal>(sql`/* insertTestModerationAppeal */
    WITH lifecycle_id AS (
      SELECT uuidv7() AS id
    ),
    new_appeal AS (
      INSERT INTO moderation_appeals (
        id,
        appellant_user_id,
        user_warning_id,
        user_suspension_id,
        community_id,
        appeal_reason,
        public_response,
        case_id,
        lifecycle_revision_token,
        created_via
      )
      VALUES (
        COALESCE(${appealId}::uuid, uuidv7()),
        ${options.appellantId}::uuid,
        ${userWarningId}::uuid,
        ${userSuspensionId}::uuid,
        ${communityId}::uuid,
        ${appealReason},
        ${publicResponse},
        ${caseId},
        (SELECT id FROM lifecycle_id),
        'system'
      )
      RETURNING *
    ),
    _lifecycle AS (
      INSERT INTO moderation_appeal_lifecycle_changes (
        id,
        moderation_appeal_id,
        change_type,
        changed_by_id,
        metadata
      )
      SELECT
        lifecycle_id.id,
        new_appeal.id,
        'create',
        ${options.appellantId}::uuid,
        '{}'::jsonb
      FROM new_appeal
      CROSS JOIN lifecycle_id
    )
    SELECT new_appeal.*, lifecycle_revision_token AS latest_lifecycle_change_id FROM new_appeal
  `)

  return rows[0]!
}

export async function resolveTestModerationAppeal(options: {
  appealId: string
  resolvedAt: Date
  resolutionAction: 'accept' | 'reduce' | 'deny'
  sentAt?: Date
}): Promise<void> {
  await write(sql`/* resolveTestModerationAppeal */
    UPDATE moderation_appeals
    SET resolved_at = ${options.resolvedAt},
        resolution_action = ${options.resolutionAction},
        sent_at = COALESCE(${options.sentAt ?? null}::timestamptz, sent_at)
    WHERE id = ${options.appealId}::uuid
  `)
}

/** Marks an appeal decided and its approved public response delivered, as the moderators do. */
export async function sendTestModerationAppealResponse(options: {
  appealId: string
  publicResponse: string
  resolutionAction?: 'accept' | 'reduce' | 'deny'
}): Promise<void> {
  await write(sql`/* sendTestModerationAppealResponse */
    UPDATE moderation_appeals
    SET public_response = ${options.publicResponse},
        approved_at = CURRENT_TIMESTAMP,
        sent_at = CURRENT_TIMESTAMP,
        resolved_at = CURRENT_TIMESTAMP,
        resolution_action = ${options.resolutionAction ?? 'accept'}
    WHERE id = ${options.appealId}::uuid
  `)
}

/** Clears a mutable appeal resolution to exercise trigger decrement maintenance. */
export async function clearTestModerationAppealResolution(appealId: string): Promise<void> {
  await write(sql`/* clearTestModerationAppealResolution */
    UPDATE moderation_appeals
    SET resolved_at = NULL, resolution_action = NULL
    WHERE id = ${appealId}::uuid
  `)
}

/** Deletes an appeal and its cascading lifecycle rows for trigger-maintenance coverage. */
export async function deleteTestModerationAppeal(appealId: string): Promise<void> {
  await write(sql`/* deleteTestModerationAppeal */
    DELETE FROM moderation_appeals
    WHERE id = ${appealId}::uuid
  `)
}

/** Seed an already approved response so delivery validation runs independently of approval. */
export async function setTestApprovedAppealResponse(
  appealId: string,
  staffId: string,
  response: string,
) {
  await write(sql`/* setTestApprovedAppealResponse */
 UPDATE moderation_appeals SET approved_at = CURRENT_TIMESTAMP, approved_by_id = ${staffId}, public_response = ${response} WHERE id = ${appealId}`)
}

export async function hasTestAppealNotification(appealId: string) {
  const { rows } = await write(sql`/* hasTestAppealNotification */
    SELECT 1 FROM notifications
    WHERE moderation_appeal_id = ${appealId}
      AND kind = 'moderation_appeal_resolved'
    LIMIT 1
  `)
  return rows.length > 0
}
