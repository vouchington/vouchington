import { readFileSync } from 'node:fs'
import { read } from '@data-stores/psql'
import { getConfiguredOAuthProviders } from '@services/oauth-accounts/configuration'
import type { OAuthProvider } from './providers.mts'

const providerReauthMethodsSql = readFileSync(
  new URL('./provider-reauth-methods.sql', import.meta.url),
  'utf8',
)

/** Each provider has at most one linked account for this user; the result is bounded by providers. */
export async function getProviderReAuthMethods(currentUserId: string): Promise<OAuthProvider[]> {
  const { rows } = await read<{ provider: OAuthProvider }>(providerReauthMethodsSql, [
    currentUserId,
  ])
  // Reauthentication uses configured providers without enabling ordinary login/link rollout modes.
  return getConfiguredOAuthProviders().filter(provider =>
    rows.some(row => row.provider === provider),
  )
}
