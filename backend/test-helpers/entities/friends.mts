import {
  beginTransaction,
  read,
  type OwnedTransaction,
  type QueryExecutor,
  write,
} from '@data-stores/psql'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import { getOAuthTokenPurpose, providers, type OAuthProvider } from './_oauth-config-support.mts'
import { getFriendsTableConfig, sourceAccountId } from './friends-config.mts'

export async function setTestOAuthAccountAccessToken(
  provider: OAuthProvider,
  providerUserId: string,
  accessToken: string,
  query: QueryExecutor = write,
): Promise<void> {
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  if (entry.tokens === 'none') throw new Error('Provider has no token columns')
  await query(
    `/* setTestOAuthAccountAccessToken */ UPDATE ${entry.table} SET access_token_ciphertext = $1 WHERE ${entry.providerUserIdColumn} = $2`,
    [
      encryptSecret(accessToken, getOAuthTokenPurpose(provider, providerUserId, 'access_token')),
      providerUserId,
    ],
  )
}

export async function setTestXAccountExpiredToken(
  xUserId: string,
  accessToken: string,
  refreshToken: string,
): Promise<void> {
  await write(
    `/* setTestXAccountExpiredToken */ UPDATE x_accounts
     SET access_token_ciphertext = $1, refresh_token_ciphertext = $2, access_token_expires_at = NOW() - INTERVAL '1 minute'
     WHERE x_user_id = $3`,
    [
      encryptSecret(accessToken, getOAuthTokenPurpose('x', xUserId, 'access_token')),
      encryptSecret(refreshToken, getOAuthTokenPurpose('x', xUserId, 'refresh_token')),
      xUserId,
    ],
  )
}

export async function getTestOAuthAccountFriendsSyncedAt(
  provider: OAuthProvider,
  providerUserId: string,
): Promise<Date | null> {
  getFriendsTableConfig(provider)
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  const { rows } = await read(
    `/* getTestOAuthAccountFriendsSyncedAt */ SELECT friends_synced_at FROM ${entry.table} WHERE ${entry.providerUserIdColumn} = $1`,
    [providerUserId],
  )
  return (rows[0]?.friends_synced_at as Date | undefined) ?? null
}

export async function getTestOAuthAccountAccessToken(
  provider: OAuthProvider,
  providerUserId: string,
  query: QueryExecutor = read,
): Promise<string | null> {
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  if (entry.tokens === 'none') throw new Error('Provider has no token columns')
  const { rows } = await query(
    `/* getTestOAuthAccountAccessToken */ SELECT access_token_ciphertext FROM ${entry.table} WHERE ${entry.providerUserIdColumn} = $1`,
    [providerUserId],
  )
  const ciphertext = rows[0]?.access_token_ciphertext as string | undefined
  return ciphertext
    ? decryptSecret(ciphertext, getOAuthTokenPurpose(provider, providerUserId, 'access_token'))
    : null
}

export async function insertTestFriend(
  provider: OAuthProvider,
  providerUserId: string,
  friendProviderUserId: string,
): Promise<void> {
  await insertTestFriends(provider, providerUserId, [friendProviderUserId])
}

export async function insertTestFriends(
  provider: OAuthProvider,
  providerUserId: string,
  friendProviderUserIds: string[],
): Promise<void> {
  getFriendsTableConfig(provider)
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  await write(
    `/* insertTestFriends */
       INSERT INTO ${entry.name}_friends (${entry.name}_account_id, ${entry.name}_friend_id, friend_${entry.name}_account_id)
       SELECT (SELECT id FROM ${entry.table} WHERE ${entry.providerUserIdColumn} = $1), friend_id,
              (SELECT id FROM ${entry.table} WHERE ${entry.providerUserIdColumn} = friend_id)
       FROM unnest($2::text[]) AS friend_id
       ON CONFLICT DO NOTHING`,
    [providerUserId, friendProviderUserIds],
  )
}

export type TestFriendRowLock = {
  release(): Promise<void>
}

export async function acquireTestFriendRowLock(
  provider: OAuthProvider,
  providerUserId: string,
  friendProviderUserId: string,
): Promise<TestFriendRowLock> {
  const config = getFriendsTableConfig(provider)
  const transaction = await beginTransaction()
  try {
    const result = await transaction(
      `/* testFriends */ SELECT 1 FROM ${config.table}
       WHERE ${config.userIdColumn} = ${sourceAccountId(provider)} AND ${config.friendIdColumn} = $2
       FOR UPDATE`,
      [providerUserId, friendProviderUserId],
    )
    if (result.rows.length === 0) throw new Error('Friend row to lock does not exist')
  } catch (err) {
    await transaction.rollback()
    throw err
  }
  return createTestFriendRowLock(transaction)
}

function createTestFriendRowLock(transaction: OwnedTransaction): TestFriendRowLock {
  let released = false
  return {
    async release() {
      if (released) return
      released = true
      await transaction.commit()
    },
  }
}

export async function getTestFriend(
  provider: OAuthProvider,
  providerUserId: string,
  friendProviderUserId: string,
): Promise<unknown[]> {
  const config = getFriendsTableConfig(provider)
  const { rows } = await read(
    `/* getTestFriend */ SELECT * FROM ${config.table} WHERE ${config.userIdColumn} = ${sourceAccountId(provider)} AND ${config.friendIdColumn} = $2`,
    [providerUserId, friendProviderUserId],
  )
  return rows
}

export async function countTestFriends(
  provider: OAuthProvider,
  providerUserId: string,
): Promise<number> {
  const config = getFriendsTableConfig(provider)
  const { rows } = await read(
    `/* countTestFriends */ SELECT COUNT(*) AS count FROM ${config.table} WHERE ${config.userIdColumn} = ${sourceAccountId(provider)}`,
    [providerUserId],
  )
  return Number(rows[0]?.count ?? 0)
}
