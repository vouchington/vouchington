import { readFileSync } from 'node:fs'
import { read, write, type QueryOptions } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import { getOAuthTokenPurpose } from '@services/oauth-accounts/upsert'

const syncAccountSql = readFileSync(new URL('./sync-account.sql', import.meta.url), 'utf8')
const updateTokensSql = readFileSync(new URL('./update-tokens.sql', import.meta.url), 'utf8')
const syncStartTimeSql = readFileSync(new URL('./sync-start-time.sql', import.meta.url), 'utf8')

export type XSyncAccount = {
  id: string
  userId: string | null
  accessTokenCiphertext: string
  refreshTokenCiphertext: string | null
  accessTokenExpiresAt: Date | null
  accessTokenExpiresAtText: string | null
}

export type XCredentialGeneration = {
  accessTokenCiphertext: string
  refreshTokenCiphertext: string | null
  accessTokenExpiresAt: string | null
}

export async function getXSyncAccount(xUserId: string): Promise<XSyncAccount | undefined> {
  const { rows } = await read<XSyncAccount>(syncAccountSql, [xUserId])
  return rows[0]
}

export async function persistXRefreshedTokens(
  xUserId: string,
  userId: string,
  generation: XCredentialGeneration,
  refreshedTokens: { accessToken: string; refreshToken: string | null; expiresAt: Date | null },
  options?: QueryOptions,
): Promise<boolean> {
  const { rowCount } = await write(
    updateTokensSql,
    [
      encryptSecret(
        refreshedTokens.accessToken,
        getOAuthTokenPurpose('x', xUserId, 'access_token'),
      ),
      refreshedTokens.refreshToken
        ? encryptSecret(
            refreshedTokens.refreshToken,
            getOAuthTokenPurpose('x', xUserId, 'refresh_token'),
          )
        : null,
      refreshedTokens.expiresAt,
      xUserId,
      userId,
      generation.accessTokenCiphertext,
      generation.refreshTokenCiphertext,
      generation.accessTokenExpiresAt,
    ],
    options,
  )
  return (rowCount ?? 0) > 0
}

export async function getXFriendSyncStartTime(): Promise<string> {
  const {
    rows: [{ now }],
  } = await read(syncStartTimeSql, [])
  return now as string
}
