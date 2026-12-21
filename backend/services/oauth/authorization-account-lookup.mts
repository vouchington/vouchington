import type { TransactionQuery } from '@data-stores/psql'
import type { OAuthAccount } from '@services/oauth-accounts/providers'
import type { BROKER_OAUTH_PROVIDERS } from './broker-config.mts'
import type { CompletionRow } from './authorization-completion-types.mts'

const providers = [
  'facebook',
  'x',
  'github',
  'linkedin',
  'microsoft',
  'google',
] as const satisfies typeof BROKER_OAUTH_PROVIDERS
const accounts = providers.map(provider => ({
  provider,
  table: `${provider}_accounts`,
  providerUserIdColumn: `${provider}_user_id`,
  emailColumn: `${provider}_user_email_address`,
  dataColumn: `${provider}_user_data`,
}))

export async function getAuthorizationAccount(
  authorization: CompletionRow,
  query: TransactionQuery,
): Promise<OAuthAccount> {
  const { provider } = authorization
  const accountId = authorization[`${provider}_account_id`]
  if (typeof accountId !== 'string') {
    throw new Error('Completed OAuth exchange has no provider account')
  }
  return readAccount(provider, accountId, query)
}

async function readAccount(
  provider: (typeof providers)[number],
  accountId: string,
  query: TransactionQuery,
): Promise<OAuthAccount> {
  const config = accounts.find(entry => entry.provider === provider)
  if (!config) throw new Error('Unsupported OAuth provider')
  const { table, providerUserIdColumn, emailColumn, dataColumn } = config
  const { rows } = await query(
    `/* getAuthorizationAccount */ SELECT
       id AS account_id,
       user_id,
       ${providerUserIdColumn} AS provider_user_id,
       ${emailColumn} AS provider_user_email_address,
       ${dataColumn} AS provider_user_data
     FROM ${table}
     WHERE id = $1`,
    [accountId],
  )
  const account = rows[0] as OAuthAccount | undefined
  if (!account) throw new Error('Completed OAuth provider account is missing')
  return account
}
