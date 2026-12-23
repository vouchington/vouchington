import { beginTransaction } from '@data-stores/psql'
import { connectBlueskyAccountInLockedTransaction } from '../services/bluesky-accounts/connect-locked.mts'

/** Attaches a claimed account as if its session check had already passed. */
export async function connectTestBlueskyAccountAfterAdmission(
  userId: string,
  account: { bluesky_did: string; link_authorization_id: string },
): Promise<void> {
  await using query = await beginTransaction()
  await connectBlueskyAccountInLockedTransaction(
    userId,
    account.bluesky_did,
    account.link_authorization_id,
    query,
    null,
  )
  await query.commit()
}
