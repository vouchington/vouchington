import { isForeignKeyViolation, isUniqueViolation } from '@vouchington/postgres'
import assert from 'http-assert'
import onError from '@modules/on-error'
import { write, read, beginTransaction } from '@data-stores/psql'
import { createUserWarningNotification } from '@services/notifications/create-user-warning-notification'
import { recordModeratorAction } from '@services/moderator-actions'
import { openOrGetOpenCase, maybeResolveCase } from '@services/moderation-cases'
import sql from 'sql-template-strings'
import type { CreatedUserWarning } from './config.mts'
import type { CreateUserWarningInput } from './parse.mts'

export async function createUserWarning(
  currentUserId: string,
  input: CreateUserWarningInput,
  options: { returnExistingForReport?: boolean } = {},
): Promise<CreatedUserWarning> {
  let warning: CreatedUserWarning
  try {
    warning = await createWarningInTransaction(currentUserId, input)
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      assert(false, 422, 'Community not found')
    }
    if (isUniqueViolation(err)) {
      if (options.returnExistingForReport && input.reportId) {
        // The earlier warning may have just committed, so a lagging replica could miss it.
        const { rows: existingRows } = await write<CreatedUserWarning>(
          sql`/* createUserWarning:existingForReport */
            SELECT id, case_id, user_id, community_id, issued_by_id, reason, public_message, report_id,
              is_from_report, revoked_at, revoked_by_id, created_at
            FROM user_warnings
            WHERE report_id = ${input.reportId}::uuid
            AND user_id = ${input.userId}::uuid
            LIMIT 1
          `,
        )
        if (existingRows[0]) return existingRows[0]
      }
      assert(false, 409, 'A warning has already been issued for this report')
    }
    throw err
  }
  // Fire-and-forget: the warning row is already committed; notification delivery is best-effort.
  createUserWarningNotification(input.userId, warning.id, warning.community_id).catch(onError)
  return warning
}

async function createWarningInTransaction(
  currentUserId: string,
  input: CreateUserWarningInput,
): Promise<CreatedUserWarning> {
  await using query = await beginTransaction()
  let caseId: string
  if (input.reportId) {
    const { rows: caseRows } = await read<{ case_id: string }>(
      sql`/* createUserWarning:caseId */ SELECT case_id FROM moderation_reports WHERE id = ${input.reportId}::uuid LIMIT 1`,
      { query },
    )
    caseId =
      caseRows[0]?.case_id ??
      (await openOrGetOpenCase({ entityType: 'user', entityId: input.userId }, { query }))
  } else {
    const { rows: userCheck } = await read<{ id: string }>(
      sql`/* createUserWarning:checkUser */ SELECT id FROM users WHERE id = ${input.userId}::uuid AND deleted_at IS NULL LIMIT 1`,
      { query },
    )
    assert(userCheck[0], 404, 'User not found')
    caseId = await openOrGetOpenCase({ entityType: 'user', entityId: input.userId }, { query })
  }
  const { rows } = await write<CreatedUserWarning>(
    sql`/* createUserWarning */
          WITH target_check AS (
            SELECT id FROM users
            WHERE id = ${input.userId}::uuid
              AND deleted_at IS NULL
            LIMIT 1
          )
          INSERT INTO user_warnings (
            user_id,
            community_id,
            issued_by_id,
            reason,
            public_message,
            report_id,
            is_from_report,
            case_id
          )
          SELECT
            ${input.userId}::uuid,
            ${input.communityId ?? null}::uuid,
            ${currentUserId}::uuid,
            ${input.reason},
            ${input.publicMessage ?? null},
            ${input.reportId ?? null}::uuid,
            ${Boolean(input.reportId)},
            ${caseId}
          FROM target_check
          RETURNING id, case_id, user_id, community_id, issued_by_id, reason, public_message, report_id,
            is_from_report, revoked_at, revoked_by_id, created_at
        `,
    { query },
  )
  const created = rows[0]
  assert(created, 404, 'User not found')

  // Derive community from the report target when not explicitly provided
  // (global admin warnings issued against community reports have no communityId in input)
  let communityId = input.communityId ?? null
  if (!communityId && input.reportId) {
    const { rows: reportRows } = await read<{ community_id: string | null }>(
      sql`/* createUserWarning:communityId */
            SELECT COALESCE(tp.community_id, rp.community_id) AS community_id
            FROM moderation_reports r
            LEFT JOIN posts tp ON r.post_id IS NOT NULL AND tp.id = r.post_id
            LEFT JOIN posts rp ON r.post_id IS NOT NULL AND tp.post_type = 'comment' AND rp.id = tp.root_post_id
            WHERE r.id = ${input.reportId}
            LIMIT 1
          `,
      { query },
    )
    communityId = reportRows[0]?.community_id ?? null
  }
  await recordModeratorAction(
    currentUserId,
    {
      actionType: 'warn',
      targetUserId: input.userId,
      communityId,
      reportId: input.reportId ?? null,
      reason: input.reason,
    },
    { query },
  )
  await maybeResolveCase(caseId, currentUserId, { query })
  await query.commit()
  return created
}
