import { beginTransaction, read, type OwnedTransaction, write } from '@data-stores/psql'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import {
  getOAuthTokenPurpose,
  getOAuthTableConfig,
  type OAuthProvider,
} from './_oauth-config-support.mts'
import { getFriendsTableConfig, sourceAccountId } from './friends-config.mts'

export async function setTestOAuthAccountAccessToken(
  provider: OAuthProvider,
  providerUserId: string,
  accessToken: string,
): Promise<void> {
  if (!getOAuthTableConfig(provider).hasTokenColumns)
    throw new Error('Provider has no token columns')
  await write(
    provider === 'facebook'
      ? `/* setTestOAuthAccountAccessToken */ UPDATE facebook_accounts SET access_token_ciphertext = $1 WHERE facebook_user_id = $2`
      : provider === 'github'
        ? `/* setTestOAuthAccountAccessToken */ UPDATE github_accounts SET access_token_ciphertext = $1 WHERE github_user_id = $2`
        : provider === 'x'
          ? `/* setTestOAuthAccountAccessToken */ UPDATE x_accounts SET access_token_ciphertext = $1 WHERE x_user_id = $2`
          : provider === 'linkedin'
            ? `/* setTestOAuthAccountAccessToken */ UPDATE linkedin_accounts SET access_token_ciphertext = $1 WHERE linkedin_user_id = $2`
            : `/* setTestOAuthAccountAccessToken */ UPDATE microsoft_accounts SET access_token_ciphertext = $1 WHERE microsoft_user_id = $2`,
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
  const { rows } = await read(
    provider === 'facebook'
      ? `/* getTestOAuthAccountFriendsSyncedAt */ SELECT friends_synced_at FROM facebook_accounts WHERE facebook_user_id = $1`
      : provider === 'github'
        ? `/* getTestOAuthAccountFriendsSyncedAt */ SELECT friends_synced_at FROM github_accounts WHERE github_user_id = $1`
        : `/* getTestOAuthAccountFriendsSyncedAt */ SELECT friends_synced_at FROM x_accounts WHERE x_user_id = $1`,
    [providerUserId],
  )
  return (rows[0]?.friends_synced_at as Date | undefined) ?? null
}

export async function getTestOAuthAccountAccessToken(
  provider: OAuthProvider,
  providerUserId: string,
): Promise<string | null> {
  if (!getOAuthTableConfig(provider).hasTokenColumns)
    throw new Error('Provider has no token columns')
  const { rows } = await read(
    provider === 'facebook'
      ? `/* getTestOAuthAccountAccessToken */ SELECT access_token_ciphertext FROM facebook_accounts WHERE facebook_user_id = $1`
      : provider === 'github'
        ? `/* getTestOAuthAccountAccessToken */ SELECT access_token_ciphertext FROM github_accounts WHERE github_user_id = $1`
        : provider === 'x'
          ? `/* getTestOAuthAccountAccessToken */ SELECT access_token_ciphertext FROM x_accounts WHERE x_user_id = $1`
          : provider === 'linkedin'
            ? `/* getTestOAuthAccountAccessToken */ SELECT access_token_ciphertext FROM linkedin_accounts WHERE linkedin_user_id = $1`
            : `/* getTestOAuthAccountAccessToken */ SELECT access_token_ciphertext FROM microsoft_accounts WHERE microsoft_user_id = $1`,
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
  await write(
    provider === 'facebook'
      ? `/* insertTestFriends */
       INSERT INTO facebook_friends (facebook_account_id, facebook_friend_id, friend_facebook_account_id)
       SELECT (SELECT id FROM facebook_accounts WHERE facebook_user_id = $1), friend_id,
              (SELECT id FROM facebook_accounts WHERE facebook_user_id = friend_id)
       FROM unnest($2::text[]) AS friend_id
       ON CONFLICT DO NOTHING`
      : provider === 'github'
        ? `/* insertTestFriends */
       INSERT INTO github_friends (github_account_id, github_friend_id, friend_github_account_id)
       SELECT (SELECT id FROM github_accounts WHERE github_user_id = $1), friend_id,
              (SELECT id FROM github_accounts WHERE github_user_id = friend_id)
       FROM unnest($2::text[]) AS friend_id
       ON CONFLICT DO NOTHING`
        : `/* insertTestFriends */
       INSERT INTO x_friends (x_account_id, x_friend_id, friend_x_account_id)
       SELECT (SELECT id FROM x_accounts WHERE x_user_id = $1), friend_id,
              (SELECT id FROM x_accounts WHERE x_user_id = friend_id)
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
