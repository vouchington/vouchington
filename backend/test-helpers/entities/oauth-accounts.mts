import { getFriendsTableConfig } from './friends-config.mts'
import { randomInt } from 'node:crypto'
import { write, type QueryExecutor } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import { upsertTestEmailDomainHostnameId } from './email-domain-hostname.mts'
import {
  getOAuthTokenPurpose,
  getOAuthTableConfig,
  providers,
  type OAuthProvider,
  type OAuthAccount,
} from './_oauth-config-support.mts'
import { insertTestOAuthAccountStatement } from './_oauth-account-insert.mts'

/** Random provider user id from a wide safe-integer range; tests share one dirty database. */
export function createRandomTestProviderUserId(): string {
  return String(randomInt(1_000_000_000, 2 ** 47))
}

export async function insertTestOAuthAccount(
  provider: OAuthProvider,
  providerUserId: string,
  providerUserEmailAddress: string | null = null,
  accountId?: string,
): Promise<OAuthAccount> {
  const config = getOAuthTableConfig(provider)
  if (accountId !== undefined && !config.accountIdColumn) {
    throw new Error(`insertTestOAuthAccount: ${provider} has no account ID column`)
  }
  const emailDomainHostnameId =
    provider !== 'x' && providerUserEmailAddress
      ? await upsertTestEmailDomainHostnameId(providerUserEmailAddress)
      : null
  const values =
    provider === 'x'
      ? [providerUserId, providerUserEmailAddress]
      : [providerUserId, providerUserEmailAddress, emailDomainHostnameId]
  if (config.accountIdColumn) values.push(accountId ?? null)
  const { rows } = await write<OAuthAccount>(insertTestOAuthAccountStatement(provider), values)
  return rows[0]
}

export async function connectTestOAuthAccount(
  provider: OAuthProvider,
  userId: string,
  providerUserId: string,
  query: QueryExecutor = write,
): Promise<void> {
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  const { rowCount } = await query(
    `/* connectTestOAuthAccount */ UPDATE ${entry.table} SET user_id = $1 WHERE ${entry.providerUserIdColumn} = $2`,
    [userId, providerUserId],
  )
  if (!rowCount) {
    throw new Error(`connectTestOAuthAccount: no ${provider} account found for ${providerUserId}`)
  }
}

export async function setTestOAuthAccountData(
  provider: OAuthProvider,
  providerUserId: string,
  data: Record<string, unknown>,
  query: QueryExecutor = write,
): Promise<void> {
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  const { rowCount } = await query(
    `/* setTestOAuthAccountData */ UPDATE ${entry.table} SET ${entry.dataColumn} = $1 WHERE ${entry.providerUserIdColumn} = $2`,
    [JSON.stringify(data), providerUserId],
  )
  if (!rowCount) {
    throw new Error(`setTestOAuthAccountData: no ${provider} account found for ${providerUserId}`)
  }
}

export async function setTestOAuthAccountTokens(
  provider: OAuthProvider,
  providerUserId: string,
  tokens: { accessToken?: string | null; refreshToken?: string | null },
): Promise<void> {
  const config = getOAuthTableConfig(provider)
  const { accessToken, refreshToken } = tokens
  if (accessToken === undefined && refreshToken === undefined) return
  if (!config.hasTokenColumns || (refreshToken !== undefined && !config.hasRefreshToken)) {
    throw new Error('Provider does not support the requested token columns')
  }
  const access = accessToken
    ? encryptSecret(accessToken, getOAuthTokenPurpose(provider, providerUserId, 'access_token'))
    : null
  if (provider === 'facebook') {
    await write(
      '/* setTestOAuthAccountTokens */ UPDATE facebook_accounts SET access_token_ciphertext = $1 WHERE facebook_user_id = $2',
      [access, providerUserId],
    )
    return
  }
  const refresh = refreshToken
    ? encryptSecret(refreshToken, getOAuthTokenPurpose(provider, providerUserId, 'refresh_token'))
    : null
  await write(
    provider === 'github'
      ? `/* setTestOAuthAccountTokens */ UPDATE github_accounts
       SET access_token_ciphertext = CASE WHEN $1 THEN $2 ELSE access_token_ciphertext END,
           refresh_token_ciphertext = CASE WHEN $3 THEN $4 ELSE refresh_token_ciphertext END
       WHERE github_user_id = $5`
      : provider === 'x'
        ? `/* setTestOAuthAccountTokens */ UPDATE x_accounts
       SET access_token_ciphertext = CASE WHEN $1 THEN $2 ELSE access_token_ciphertext END,
           refresh_token_ciphertext = CASE WHEN $3 THEN $4 ELSE refresh_token_ciphertext END
       WHERE x_user_id = $5`
        : provider === 'linkedin'
          ? `/* setTestOAuthAccountTokens */ UPDATE linkedin_accounts
       SET access_token_ciphertext = CASE WHEN $1 THEN $2 ELSE access_token_ciphertext END,
           refresh_token_ciphertext = CASE WHEN $3 THEN $4 ELSE refresh_token_ciphertext END
       WHERE linkedin_user_id = $5`
          : `/* setTestOAuthAccountTokens */ UPDATE microsoft_accounts
       SET access_token_ciphertext = CASE WHEN $1 THEN $2 ELSE access_token_ciphertext END,
           refresh_token_ciphertext = CASE WHEN $3 THEN $4 ELSE refresh_token_ciphertext END
       WHERE microsoft_user_id = $5`,
    [accessToken !== undefined, access, refreshToken !== undefined, refresh, providerUserId],
  )
}

export async function setTestOAuthAccountFriendsSyncedAt(
  provider: OAuthProvider,
  providerUserId: string,
  syncedAt: 'now' | 'expired' | null,
): Promise<void> {
  getFriendsTableConfig(provider)
  await write(
    provider === 'facebook'
      ? `/* setTestOAuthAccountFriendsSyncedAt */ UPDATE facebook_accounts
       SET friends_synced_at = CASE $2::text WHEN 'now' THEN NOW() WHEN 'expired' THEN NOW() - INTERVAL '1 hour' END
       WHERE facebook_user_id = $1`
      : provider === 'github'
        ? `/* setTestOAuthAccountFriendsSyncedAt */ UPDATE github_accounts
       SET friends_synced_at = CASE $2::text WHEN 'now' THEN NOW() WHEN 'expired' THEN NOW() - INTERVAL '1 hour' END
       WHERE github_user_id = $1`
        : `/* setTestOAuthAccountFriendsSyncedAt */ UPDATE x_accounts
       SET friends_synced_at = CASE $2::text WHEN 'now' THEN NOW() WHEN 'expired' THEN NOW() - INTERVAL '1 hour' END
       WHERE x_user_id = $1`,
    [providerUserId, syncedAt],
  )
}

export async function setTestOAuthAccountTokenExpiry(
  provider: OAuthProvider,
  providerUserId: string,
  expired: boolean,
): Promise<void> {
  if (!getOAuthTableConfig(provider).hasTokenColumns)
    throw new Error('Provider has no token columns')
  await write(
    provider === 'facebook'
      ? `/* setTestOAuthAccountTokenExpiry */ UPDATE facebook_accounts
       SET access_token_expires_at = NOW() + $2::interval WHERE facebook_user_id = $1`
      : provider === 'github'
        ? `/* setTestOAuthAccountTokenExpiry */ UPDATE github_accounts
       SET access_token_expires_at = NOW() + $2::interval WHERE github_user_id = $1`
        : provider === 'x'
          ? `/* setTestOAuthAccountTokenExpiry */ UPDATE x_accounts
       SET access_token_expires_at = NOW() + $2::interval WHERE x_user_id = $1`
          : provider === 'linkedin'
            ? `/* setTestOAuthAccountTokenExpiry */ UPDATE linkedin_accounts
       SET access_token_expires_at = NOW() + $2::interval WHERE linkedin_user_id = $1`
            : `/* setTestOAuthAccountTokenExpiry */ UPDATE microsoft_accounts
       SET access_token_expires_at = NOW() + $2::interval WHERE microsoft_user_id = $1`,
    [providerUserId, expired ? '-1 hour' : '1 hour'],
  )
}

export async function deleteTestOAuthAccount(
  provider: OAuthProvider,
  providerUserId: string,
  query: QueryExecutor = write,
): Promise<void> {
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  await query(
    `/* deleteTestOAuthAccount */ DELETE FROM ${entry.table} WHERE ${entry.providerUserIdColumn} = $1`,
    [providerUserId],
  )
}

export {
  getTestOAuthAccountRaw,
  getTestOAuthAccountEmailDomainHostnameId,
} from './oauth-account-raw.mts'
