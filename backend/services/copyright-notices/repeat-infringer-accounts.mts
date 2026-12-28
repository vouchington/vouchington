import { createAsyncGeneratorFromCursor, read } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'

type CopyrightRepeatInfringerNoticeAccount = {
  account_user_id: string
  account_username: string | null
  account_is_deleted: boolean | null
  incident_id: string
  is_operative: boolean
  open_review_id: string | null
  termination_in_effect: boolean
}

export async function listCopyrightRepeatInfringerAccountsForNotice(
  currentUser: PrivateUser,
  noticeId: string,
): Promise<CopyrightRepeatInfringerNoticeAccount[]> {
  assert(currentUserCanReviewCopyrightNotices(currentUser), 403, 'Forbidden')
  const notice = await read<{ id: string }>(sql`/* requireCopyrightRepeatInfringerNotice */
    SELECT id FROM copyright_notices WHERE id = ${noticeId}::uuid
  `)
  assert(notice.rows[0], 404, 'Copyright notice not found')
  const rows: CopyrightRepeatInfringerNoticeAccount[] = []
  for await (const row of createAsyncGeneratorFromCursor<CopyrightRepeatInfringerNoticeAccount>(
    sql`
      /* listCopyrightRepeatInfringerAccountsForNotice */
      SELECT incident.account_user_id,
        account.username AS account_username,
        CASE WHEN incident.account_user_id IS NULL THEN NULL ELSE account.id IS NULL END AS account_is_deleted,
        incident.id AS incident_id,
        incident.is_operative,
        open_review.id AS open_review_id,
        COALESCE(account_state.is_termination_in_effect, false) AS termination_in_effect
      FROM copyright_repeat_infringer_incidents incident
      LEFT JOIN users account ON account.id = incident.account_user_id AND account.deleted_at IS NULL
      LEFT JOIN copyright_repeat_infringer_account_states account_state
        ON account_state.account_user_id = incident.account_user_id
      LEFT JOIN copyright_repeat_infringer_reviews open_review
        ON open_review.id = account_state.current_open_review_identity_id
      WHERE incident.copyright_notice_id = ${noticeId}
      ORDER BY incident.account_user_id
    `,
    { batchSize: getCopyrightSweepLimits().batchSize, readOnly: true },
  )) {
    rows.push(row)
  }
  return rows
}
