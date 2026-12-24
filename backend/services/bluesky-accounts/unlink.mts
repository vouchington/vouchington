import { invalidate } from '@services/entity-cache/invalidate'
import { registerPostCommitAction, type TransactionQuery } from '@data-stores/psql'
import { enqueueOnUserUpdatedBestEffort } from '@queues/entity-listeners/enqueues'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'

// Vouchington holds no Bluesky credential, so unlinking only removes the link. The authorization is
// updated first, the same lock order that attaching uses.
export async function unlinkBlueskyAccount(userId: string, query: TransactionQuery): Promise<void> {
  const {
    rows: [authorization],
  } = await query<{ id: string }>(sql`/* unlinkBlueskyAccount:authorization */
    UPDATE bluesky_link_authorizations
    SET revoked_at = clock_timestamp()
    WHERE id = (SELECT link_authorization_id FROM bluesky_linked_accounts WHERE user_id = ${userId})
      AND status = 'attached'
    RETURNING id`)
  if (!authorization) {
    // An earlier unlink may have committed and then failed to evict, so a repeat repairs the profile.
    await invalidate.users(userId)
    throw createHttpError(404, 'No Bluesky account linked')
  }
  await query(sql`/* unlinkBlueskyAccount:account */
    DELETE FROM bluesky_linked_accounts
    WHERE link_authorization_id = ${authorization.id}`)
  registerPostCommitAction(query, async () => {
    // Drops the cached GET /api/v1/my/identity read.
    await invalidate.users(userId)
    await enqueueOnUserUpdatedBestEffort(userId)
  })
}
