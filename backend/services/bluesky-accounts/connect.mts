import { invalidate } from '@services/entity-cache/invalidate'
import { lockBlueskyInitiatingSession } from './initiating-session.mts'
import { read, beginTransaction, type QueryOptions } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { enqueueOnUserUpdatedBestEffort } from '@queues/entity-listeners/enqueues'
import { connectBlueskyAccountInLockedTransaction } from './connect-locked.mts'
import { lockAuthorization } from './link-authorization.mts'

export interface BlueskyLinkedAccount {
  bluesky_did: string
  handle: string | null
  link_authorization_id: string
  created_at: Date
  updated_at: Date
}

// Links a Bluesky DID to a Vouchington user. claimBlueskyIdentity has already created the row with the
// verified handle, so this only ever attaches user_id to it, mirroring @services/oauth-accounts's connectOAuthAccountToUser
// 409-if-linked-elsewhere shape, plus the reverse-direction guard in connect-locked.mts (one Bluesky account per
// Vouchington user).
export async function connectBlueskyAccountToUser(
  userId: string,
  did: string,
  options: { linkAuthorizationId: string },
): Promise<void> {
  await using transactionQuery = await beginTransaction()
  await connectBlueskyAccountInTransaction(
    userId,
    did,
    options.linkAuthorizationId,
    transactionQuery,
  )
  await transactionQuery.commit()
  await invalidate.users(userId)
  await enqueueOnUserUpdatedBestEffort(userId)
}

async function connectBlueskyAccountInTransaction(
  userId: string,
  did: string,
  linkAuthorizationId: string,
  query: TransactionQuery,
): Promise<void> {
  const actorSessionId = await lockBlueskyConnectionAdmission(userId, linkAuthorizationId, query)
  return connectBlueskyAccountInLockedTransaction(
    userId,
    did,
    linkAuthorizationId,
    query,
    actorSessionId,
  )
}

async function lockBlueskyConnectionAdmission(
  userId: string,
  linkAuthorizationId: string,
  query: TransactionQuery,
): Promise<string | null> {
  const actorSessionId = await lockBlueskyInitiatingSession(userId, linkAuthorizationId, query)
  await lockAuthorization(linkAuthorizationId, userId, query)
  return actorSessionId
}

export async function getBlueskyLinkedAccountForUser(
  userId: string,
  options: QueryOptions = {},
): Promise<BlueskyLinkedAccount | null> {
  const accounts = await getBlueskyLinkedAccountsByUserIds([userId], options)
  return accounts.get(userId) ?? null
}

export async function getBlueskyLinkedAccountsByUserIds(
  userIds: readonly string[],
  options: QueryOptions = {},
): Promise<Map<string, BlueskyLinkedAccount>> {
  const { rows } = await read<BlueskyLinkedAccount & { user_id: string }>(
    sql`/* getBlueskyLinkedAccountsByUserIds */
      SELECT account.user_id, account.bluesky_did, account.handle, account.link_authorization_id,
             account.created_at, account.updated_at
      FROM bluesky_linked_accounts account
      JOIN bluesky_link_authorizations link_auth
        ON link_auth.id = account.link_authorization_id
       AND link_auth.user_id = account.user_id
       AND link_auth.status = 'attached'
      JOIN users ON users.id = account.user_id AND users.deleted_at IS NULL
      WHERE account.user_id = ANY(${userIds}::uuid[])
        AND NOT EXISTS (
          SELECT 1 FROM user_suspensions
          WHERE user_id = users.id AND lifted_at IS NULL
        )`,
    options,
  )
  return new Map(rows.map(({ user_id, ...account }) => [user_id, account]))
}
