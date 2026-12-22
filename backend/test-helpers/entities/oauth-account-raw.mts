import { read, type QueryExecutor } from '@data-stores/psql'
import { decryptSecret } from '@modules/token-secrets'
import {
  getOAuthTokenPurpose,
  getOAuthTableConfig,
  providers,
  type OAuthProvider,
} from './_oauth-config-support.mts'

type RawOAuthAccountRow = {
  user_id: string | null
  provider_user_email_address: string | null
  provider_user_data: Record<string, unknown>
  access_token: string | null
  refresh_token: string | null
  access_token_expires_at: Date | null
}

function getTestOAuthAccountRawStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* getTestOAuthAccountRaw */ SELECT user_id, facebook_user_email_address AS provider_user_email_address, facebook_user_data AS provider_user_data, access_token_ciphertext AS access_token, NULL AS refresh_token, access_token_expires_at
     FROM facebook_accounts
     WHERE facebook_user_id = $1`
    case 'apple':
      return `/* getTestOAuthAccountRaw */ SELECT user_id, apple_user_email_address AS provider_user_email_address, apple_user_data AS provider_user_data, NULL AS access_token, NULL AS refresh_token, NULL AS access_token_expires_at
     FROM apple_accounts
     WHERE apple_user_id = $1`
    case 'google':
      return `/* getTestOAuthAccountRaw */ SELECT user_id, google_user_email_address AS provider_user_email_address, google_user_data AS provider_user_data, NULL AS access_token, NULL AS refresh_token, NULL AS access_token_expires_at
     FROM google_accounts
     WHERE google_user_id = $1`
    case 'x':
      return `/* getTestOAuthAccountRaw */ SELECT user_id, x_user_email_address AS provider_user_email_address, x_user_data AS provider_user_data, access_token_ciphertext AS access_token, refresh_token_ciphertext AS refresh_token, access_token_expires_at
     FROM x_accounts
     WHERE x_user_id = $1`
    case 'linkedin':
      return `/* getTestOAuthAccountRaw */ SELECT user_id, linkedin_user_email_address AS provider_user_email_address, linkedin_user_data AS provider_user_data, access_token_ciphertext AS access_token, refresh_token_ciphertext AS refresh_token, access_token_expires_at
     FROM linkedin_accounts
     WHERE linkedin_user_id = $1`
    case 'microsoft':
      return `/* getTestOAuthAccountRaw */ SELECT user_id, microsoft_user_email_address AS provider_user_email_address, microsoft_user_data AS provider_user_data, access_token_ciphertext AS access_token, refresh_token_ciphertext AS refresh_token, access_token_expires_at
     FROM microsoft_accounts
     WHERE microsoft_user_id = $1`
    case 'github':
      return `/* getTestOAuthAccountRaw */ SELECT user_id, github_user_email_address AS provider_user_email_address, github_user_data AS provider_user_data, access_token_ciphertext AS access_token, refresh_token_ciphertext AS refresh_token, access_token_expires_at
     FROM github_accounts
     WHERE github_user_id = $1`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

/** Read one owned OAuth fixture with decrypted tokens for deletion and replay assertions. */
export async function getTestOAuthAccountRaw(
  provider: OAuthProvider,
  providerUserId: string,
): Promise<RawOAuthAccountRow | null> {
  getOAuthTableConfig(provider)
  const { rows } = await read<RawOAuthAccountRow>(getTestOAuthAccountRawStatement(provider), [
    providerUserId,
  ])
  const row = rows[0]
  if (!row) return null
  if (row.access_token) {
    row.access_token = decryptSecret(
      row.access_token,
      getOAuthTokenPurpose(provider, providerUserId, 'access_token'),
    )
  }
  if (row.refresh_token) {
    row.refresh_token = decryptSecret(
      row.refresh_token,
      getOAuthTokenPurpose(provider, providerUserId, 'refresh_token'),
    )
  }
  return row
}

export async function getTestOAuthAccountEmailDomainHostnameId(
  provider: Exclude<OAuthProvider, 'x'>,
  providerUserId: string,
  query: QueryExecutor = read,
): Promise<string | null> {
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  if (entry.name === 'x') throw new Error('Invalid OAuth provider')
  const result = await query<{ email_domain_hostname_id: string | null }>(
    `/* getTestOAuthAccountEmailDomainHostnameId */
       SELECT email_domain_hostname_id FROM ${entry.table}
       WHERE ${entry.providerUserIdColumn} = $1`,
    [providerUserId],
  )
  return result.rows[0]?.email_domain_hostname_id ?? null
}
