import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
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
  await claimAuthorization(authorization, identity.did, query)
  if (!(await insertUnattachedAccount(authorization.id, identity, query))) {
    throw createHttpError(409, 'This Bluesky account is already linked')
  }
  await query.commit()
}

async function claimAuthorization(
  authorization: BlueskyLinkAuthorization,
  did: string,
  query: TransactionQuery,
): Promise<void> {
  // First, while this row is unclaimed: two sign-ins that each held a claim could wait for each other.
  await endReplacedSignIn(authorization, did, query)
  const { rowCount: claimed } = await query(sql`/* claimBlueskyIdentity:authorization */
    UPDATE bluesky_link_authorizations
    SET callback_claimed_at = clock_timestamp(), claimed_did = ${did}
    WHERE id = ${authorization.id}
      AND user_id = ${authorization.user_id}
      AND status = 'pending'
      AND expires_at > CURRENT_TIMESTAMP`)
  if (!claimed) throw createHttpError(409, 'This Bluesky authorization is not claimable')
}

async function insertUnattachedAccount(
  authorizationId: string,
  identity: Pick<BlueskyVerifiedIdentity, 'did' | 'handle'>,
  query: TransactionQuery,
): Promise<boolean> {
  const { rowCount } = await query(sql`/* claimBlueskyIdentity:account */
    INSERT INTO bluesky_linked_accounts (link_authorization_id, bluesky_did, handle)
    VALUES (${authorizationId}, ${identity.did}, ${identity.handle})
    ON CONFLICT (bluesky_did) DO NOTHING`)
  return Boolean(rowCount)
}

/**
 * Ends an unfinished sign-in that still holds this Bluesky account, when it has expired or the same
 * member started it. Another member's live sign-in stays: ending it would let either one stop the
 * other from linking.
 */
async function endReplacedSignIn(
  authorization: BlueskyLinkAuthorization,
  did: string,
  query: TransactionQuery,
): Promise<void> {
  const {
    rows: [replaced],
  } = await query<{ id: string }>(sql`/* endReplacedBlueskySignIn */
    UPDATE bluesky_link_authorizations
    SET expired_at = CASE WHEN expires_at <= CURRENT_TIMESTAMP THEN clock_timestamp() END,
        rejected_at = CASE WHEN expires_at > CURRENT_TIMESTAMP THEN clock_timestamp() END
    WHERE id = (
        SELECT link_authorization_id FROM bluesky_linked_accounts
        WHERE bluesky_did = ${did} AND user_id IS NULL
      )
      AND status IN ('callback_claimed', 'handoff_ready')
      AND (user_id = ${authorization.user_id} OR expires_at <= CURRENT_TIMESTAMP)
    RETURNING id`)
  if (!replaced) return
  await query(sql`/* endReplacedBlueskySignIn:account */
    DELETE FROM bluesky_linked_accounts
    WHERE link_authorization_id = ${replaced.id} AND user_id IS NULL`)
}
