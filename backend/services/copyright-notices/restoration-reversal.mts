import { insertCopyrightActionIntent } from './action-intent-insertion.mts'
import type { TransactionQuery } from '@data-stores/psql/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import type { CopyrightActionIntentRecord } from './types.mts'
import { removeCopyrightStaydownEntryInTransaction } from './staydown-registration.mts'
import { anyReversalSourceSql } from './restriction-reversal-sources-sql.mts'

/** The caller locks the case before deciding which restrictions to reverse. */
export async function createCopyrightRestoreIntentForReversalInTransaction(
  restrictionId: string,
  transaction: TransactionQuery,
): Promise<CopyrightActionIntentRecord> {
  const { rows } = await transaction<{
    copyright_notice_id: string
    placement_id: string
    reversal_authorized: boolean
    lifted_at: Date | null
  }>(
    sql`/* createCopyrightRestoreIntentForReversalInTransaction:read */
    SELECT notice.id AS copyright_notice_id, target.placement_id, restriction.lifted_at, `.append(
      anyReversalSourceSql(),
    ).append(sql` AS reversal_authorized
    FROM copyright_restrictions restriction
    JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
    JOIN copyright_notices notice ON notice.id = target.copyright_notice_id
    WHERE restriction.id = ${restrictionId}
  `),
  )
  const restriction = rows[0]
  assert(restriction, 404, 'Copyright restriction not found')
  assert(
    restriction.reversal_authorized && restriction.lifted_at === null,
    409,
    'Copyright restriction is not awaiting reversal delivery',
  )
  // A reversed restriction no longer vouches for the image, so staydown stops without waiting for
  // the restore action to be delivered.
  await removeCopyrightStaydownEntryInTransaction(restrictionId, transaction)
  const placement = (
    await transaction<{ revision: number }>(sql`/* copyrightRestoreRevision */
    SELECT revision FROM media_placements WHERE id = ${restriction.placement_id}
  `)
  ).rows[0]
  assert(placement, 409, 'Copyright placement is unavailable')
  const intent = await insertCopyrightActionIntent(
    transaction,
    restrictionId,
    placement.revision,
    'restore',
  )
  await transaction(sql`/* createCopyrightRestoreIntentForReversalInTransaction:event */
    INSERT INTO copyright_notice_lifecycle_changes (copyright_notice_id, change_type, copyright_notice_action_intent_id)
    VALUES (${restriction.copyright_notice_id}, 'reversal_restoration_intent_created', ${intent.id})
  `)
  return intent
}
