import { beginTransaction } from '@data-stores/psql'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'
import type { BlueskyVerifiedIdentity } from '@modules/bluesky-oauth'
import { lockBlueskyInitiatingSession } from './initiating-session.mts'
import type { BlueskyLinkAuthorization } from './link-authorization.mts'

// Records which Bluesky account completed this sign-in. The row stays unattached, and grants
// nothing, until connectBlueskyAccountToUser attaches it under the same authorization.
export async function claimBlueskyIdentity(
  authorization: BlueskyLinkAuthorization,
  identity: Pick<BlueskyVerifiedIdentity, 'did' | 'handle'>,
): Promise<void> {
  await using query = await beginTransaction()
  await lockBlueskyInitiatingSession(authorization.user_id, authorization.id, query)
  const { rowCount: claimed } = await query(sql`/* claimBlueskyIdentity:authorization */
    UPDATE bluesky_link_authorizations
    SET callback_claimed_at = clock_timestamp(), claimed_did = ${identity.did}
    WHERE id = ${authorization.id}
      AND user_id = ${authorization.user_id}
      AND status = 'pending'
      AND expires_at > CURRENT_TIMESTAMP`)
  if (!claimed) throw createHttpError(409, 'This Bluesky authorization is not claimable')
  const { rowCount: inserted } = await query(sql`/* claimBlueskyIdentity:account */
    INSERT INTO bluesky_linked_accounts (link_authorization_id, bluesky_did, handle)
    VALUES (${authorization.id}, ${identity.did}, ${identity.handle})
    ON CONFLICT (bluesky_did) DO NOTHING`)
  if (!inserted) throw createHttpError(409, 'This Bluesky account is already linked')
  await query.commit()
}
