import type { ModerationAppealResponse } from './types.mts'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import type { ModerationAppeal } from './config.mts'
import { getModerationAppealAfterMutation, getModerationAppealByIdFromPrimary } from './get.mts'

type ApprovedAppeal = Pick<
  ModerationAppeal,
  | 'id'
  | 'drafted_at'
  | 'edited_at'
  | 'approved_at'
  | 'sent_at'
  | 'resolved_at'
  | 'resolution_action'
>

export async function approveModerationAppeal(
  staffUserId: string,
  appealId: string,
  publicResponse: string,
  viewer?: PrivateUser | null,
): Promise<ModerationAppealResponse> {
  assert(publicResponse.trim(), 422, 'Appeal response cannot be blank')
  const now = new Date()
  const { rows } = await write<ApprovedAppeal>(sql`/* approveModerationAppeal */
    WITH lifecycle_change_id AS (
      SELECT uuidv7() AS id
    ),
    updated AS (
      UPDATE moderation_appeals
      SET approved_at = ${now},
          approved_by_id = ${staffUserId},
          lifecycle_revision_token = (SELECT id FROM lifecycle_change_id)
      WHERE id = ${appealId}
        AND sent_at IS NULL
        AND resolved_at IS NULL
        AND approved_at IS NULL
        AND public_response = ${publicResponse}
      RETURNING
        id, drafted_at, edited_at, approved_at, sent_at, resolved_at, resolution_action
    ),
    inserted_change AS (
      INSERT INTO moderation_appeal_lifecycle_changes (
        id,
        moderation_appeal_id,
        change_type,
        changed_by_id,
        metadata
      )
      SELECT
        lifecycle_change_id.id,
        updated.id,
        'approve',
        ${staffUserId},
        '{}'::jsonb
      FROM updated
      CROSS JOIN lifecycle_change_id
    )
    SELECT * FROM updated
  `)
  if (!rows[0]) {
    const appeal = await getModerationAppealByIdFromPrimary(appealId)
    assert(
      appeal && !appeal.sent_at && !appeal.resolved_at && appeal.public_response != null,
      404,
      'Appeal not found, already sent, or has no public response to approve',
    )
    assert(false, 409, 'Appeal changed. Review the current response before approving.')
  }
  return getModerationAppealAfterMutation(appealId, { viewer })
}
