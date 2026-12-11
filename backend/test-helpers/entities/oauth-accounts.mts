import { randomInt } from 'node:crypto'
import { read, write } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import { upsertTestEmailDomainHostnameId } from './email-domain-hostname.mts'
import {
  getOAuthTokenPurpose,
  getOAuthTableConfig,
  type OAuthProvider,
  type OAuthAccount,
} from './_oauth-config-support.mts'
import { defaultIdStatement } from './_oauth-account-insert-with-default-id.mts'
import { explicitIdStatement } from './_oauth-account-insert-with-explicit-id.mts'
import {
  getTestOAuthAccountEmailDomainHostnameIdStatement,
  connectTestOAuthAccountStatement,
  setTestOAuthAccountDataStatement,
  deleteTestOAuthAccountStatement,
} from './_oauth-account-statements.mts'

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
  if (accountId !== undefined) values.push(accountId)
  const { rows } = await write<OAuthAccount>(
    accountId === undefined || provider === 'linkedin'
      ? defaultIdStatement(provider)
      : explicitIdStatement(provider),
    values,
  )
  return rows[0]
}

export async function getTestOAuthAccountEmailDomainHostnameId(
  provider: Exclude<OAuthProvider, 'x'>,
  providerUserId: string,
): Promise<string | null> {
  const result = await read<{ email_domain_hostname_id: string | null }>(
    getTestOAuthAccountEmailDomainHostnameIdStatement(provider),
    [providerUserId],
  )
  return result.rows[0]?.email_domain_hostname_id ?? null
}

export async function connectTestOAuthAccount(
  provider: OAuthProvider,
  userId: string,
  providerUserId: string,
): Promise<void> {
  const { rowCount } = await write(connectTestOAuthAccountStatement(provider), [
    userId,
    providerUserId,
  ])
  if (!rowCount) {
    throw new Error(`connectTestOAuthAccount: no ${provider} account found for ${providerUserId}`)
  }
}

export async function setTestOAuthAccountData(
  provider: OAuthProvider,
  providerUserId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const { rowCount } = await write(setTestOAuthAccountDataStatement(provider), [
    JSON.stringify(data),
    providerUserId,
  ])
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
  const sets: string[] = []
  const values: unknown[] = []
  let paramIndex = 1
  if (tokens.accessToken !== undefined) {
    sets.push(`access_token_ciphertext = $${paramIndex++}`)
    values.push(
      tokens.accessToken
        ? encryptSecret(
            tokens.accessToken,
            getOAuthTokenPurpose(provider, providerUserId, 'access_token'),
          )
        : null,
    )
  }
  if (tokens.refreshToken !== undefined) {
    sets.push(`refresh_token_ciphertext = $${paramIndex++}`)
    values.push(
      tokens.refreshToken
        ? encryptSecret(
            tokens.refreshToken,
            getOAuthTokenPurpose(provider, providerUserId, 'refresh_token'),
          )
        : null,
    )
  }
  if (sets.length === 0) return
  values.push(providerUserId)
  await write(
    `/* setTestOAuthAccountTokens */ UPDATE ${config.table} SET ${sets.join(', ')} WHERE ${config.providerUserIdColumn} = $${paramIndex}`,
    values,
  )
}

export async function setTestOAuthAccountFriendsSyncedAt(
  provider: OAuthProvider,
  providerUserId: string,
  syncedAt: 'now' | 'expired' | null,
): Promise<void> {
  const config = getOAuthTableConfig(provider)
  const value =
    syncedAt === 'now' ? 'NOW()' : syncedAt === 'expired' ? "NOW() - INTERVAL '1 hour'" : 'NULL'
  await write(
    `/* setTestOAuthAccountFriendsSyncedAt */ UPDATE ${config.table} SET friends_synced_at = ${value} WHERE ${config.providerUserIdColumn} = $1`,
    [providerUserId],
  )
}

export async function setTestOAuthAccountTokenExpiry(
  provider: OAuthProvider,
  providerUserId: string,
  expired: boolean,
): Promise<void> {
  const config = getOAuthTableConfig(provider)
  const value = expired ? "NOW() - INTERVAL '1 hour'" : "NOW() + INTERVAL '1 hour'"
  await write(
    `/* setTestOAuthAccountTokenExpiry */ UPDATE ${config.table} SET access_token_expires_at = ${value} WHERE ${config.providerUserIdColumn} = $1`,
    [providerUserId],
  )
}

export async function deleteTestOAuthAccount(
  provider: OAuthProvider,
  providerUserId: string,
): Promise<void> {
  await write(deleteTestOAuthAccountStatement(provider), [providerUserId])
}

export { getTestOAuthAccountRaw } from './oauth-account-raw.mts'
