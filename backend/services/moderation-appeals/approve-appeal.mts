import { ecmaScriptTrimCharacters } from '@modules/utils/trim-characters'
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
  reviewed: string | { latestLifecycleChangeId: string },
  viewer?: PrivateUser | null,
): Promise<ModerationAppealResponse> {
  if (typeof reviewed === 'string') assert(reviewed.trim(), 422, 'Appeal response cannot be blank')
  const match =
    typeof reviewed === 'string'
      ? sql`public_response = ${reviewed}`
      : sql`lifecycle_revision_token = ${reviewed.latestLifecycleChangeId}`
  const now = new Date()
  const statement = sql`/* approveModerationAppeal */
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
        AND char_length(btrim(public_response, ${ecmaScriptTrimCharacters})) > 0
        AND `.append(match).append(sql`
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
  const { rows } = await write<ApprovedAppeal>(statement)
  if (!rows[0]) {
    const appeal = await getModerationAppealByIdFromPrimary(appealId)
    assert(
      appeal && !appeal.sent_at && !appeal.resolved_at && appeal.public_response != null,
      404,
      'Appeal not found, already sent, or has no public response to approve',
    )
    assert(appeal.public_response.trim(), 422, 'Appeal response cannot be blank')
    assert(false, 409, 'Appeal changed. Review the current response before approving.')
  }
  return getModerationAppealAfterMutation(appealId, { viewer })
}
