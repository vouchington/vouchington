import type { TransactionQuery } from '@data-stores/psql'
import createHttpError from 'http-errors'
import type { OAuthProvider } from './providers.mts'

const brokerProviders = [
  'facebook',
  'google',
  'x',
  'github',
  'linkedin',
  'microsoft',
] as const satisfies readonly OAuthProvider[]
const brokerAccounts = brokerProviders.map(provider => ({
  provider,
  idColumn: `${provider}_account_id`,
}))

export async function completeOAuthAuthorizationExchange(
  provider: OAuthProvider,
  authorizationId: string,
  authorizationClaimId: string,
  providerAccountId: string,
  query: TransactionQuery,
): Promise<void> {
  const account = brokerAccounts.find(entry => entry.provider === provider)
  if (!account) throw new Error(`OAuth authorization broker does not support ${provider}`)
  const { rowCount } = await query(
    `/* completeOAuthAuthorizationExchange */ UPDATE oauth_authorizations
     SET          ${account.idColumn} = $2,
         callback_code_ciphertext = NULL,
         exchange_claim_id = NULL,
         completion_ready_at = CURRENT_TIMESTAMP
     WHERE id = $1
       AND provider = $3
       AND status = 'callback_received'
       AND exchange_claim_id = $4`,
    [authorizationId, providerAccountId, provider, authorizationClaimId],
  )
  if (rowCount !== 1) {
    throw createHttpError(409, 'OAuth authorization exchange is no longer active')
  }
}
