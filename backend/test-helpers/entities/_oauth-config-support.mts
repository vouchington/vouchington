// Internal support module (leading underscore = not part of the public barrel).
// Duplicates the oauth-accounts domain's provider table config and token-purpose helper so
// test-helpers does not depend on that service package, which would otherwise create a workspace
// dependency cycle (every backend service devDeps test-helpers for its tests). Both duplicated
// items are pure data/logic with zero imports in their source of truth — a plain config object and
// a string-template function — so the duplication cannot drift into a data-store/service dependency.

export const providers = [
  {
    name: 'facebook',
    table: 'facebook_accounts',
    providerUserIdColumn: 'facebook_user_id',
    dataColumn: 'facebook_user_data',
    tokens: 'access',
  },
  {
    name: 'apple',
    table: 'apple_accounts',
    providerUserIdColumn: 'apple_user_id',
    dataColumn: 'apple_user_data',
    tokens: 'none',
  },
  {
    name: 'google',
    table: 'google_accounts',
    providerUserIdColumn: 'google_user_id',
    dataColumn: 'google_user_data',
    tokens: 'none',
  },
  {
    name: 'x',
    table: 'x_accounts',
    providerUserIdColumn: 'x_user_id',
    dataColumn: 'x_user_data',
    tokens: 'refresh',
  },
  {
    name: 'linkedin',
    table: 'linkedin_accounts',
    providerUserIdColumn: 'linkedin_user_id',
    dataColumn: 'linkedin_user_data',
    tokens: 'refresh',
  },
  {
    name: 'microsoft',
    table: 'microsoft_accounts',
    providerUserIdColumn: 'microsoft_user_id',
    dataColumn: 'microsoft_user_data',
    tokens: 'refresh',
  },
  {
    name: 'github',
    table: 'github_accounts',
    providerUserIdColumn: 'github_user_id',
    dataColumn: 'github_user_data',
    tokens: 'refresh',
  },
] as const
export type OAuthProvider = (typeof providers)[number]['name']

export type OAuthAccount = {
  user_id: string | null
  account_id?: string
  provider_user_id: string
  provider_user_email_address: string | null
  provider_user_data: Record<string, unknown>
}

type OAuthTableConfig = Readonly<{
  table: string
  userIdColumn: string
  providerUserIdColumn: string
  emailColumn: string
  dataColumn: string
  hasTokenColumns: boolean
  hasRefreshToken: boolean
  accountIdColumn?: string
}>

export function getOAuthTableConfig(provider: OAuthProvider): OAuthTableConfig {
  const entry = providers.find(item => item.name === provider)
  if (!entry) throw new Error('Invalid OAuth provider')
  return Object.freeze({
    table: entry.table,
    userIdColumn: 'user_id',
    providerUserIdColumn: entry.providerUserIdColumn,
    emailColumn: `${provider}_user_email_address`,
    dataColumn: entry.dataColumn,
    hasTokenColumns: entry.tokens !== 'none',
    hasRefreshToken: entry.tokens === 'refresh',
    ...(provider === 'linkedin' ? {} : { accountIdColumn: 'id' }),
  })
}

export function getOAuthTokenPurpose(
  provider: OAuthProvider,
  providerUserId: string,
  column: 'access_token' | 'refresh_token',
): string {
  return `oauth:${provider}:${providerUserId}:${column}`
}
