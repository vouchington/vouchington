import type { BrokerOAuthProvider } from './broker-config.mts'

const authorizationAccountIdentifiers = {
  facebook: {
    table: 'facebook_accounts',
    providerUserIdColumn: 'facebook_user_id',
    accountIdColumn: 'id',
    authorizationAccountColumn: 'facebook_account_id',
    emailColumn: 'facebook_user_email_address',
    dataColumn: 'facebook_user_data',
  },
  x: {
    table: 'x_accounts',
    providerUserIdColumn: 'x_user_id',
    accountIdColumn: 'id',
    authorizationAccountColumn: 'x_account_id',
    emailColumn: 'x_user_email_address',
    dataColumn: 'x_user_data',
  },
  github: {
    table: 'github_accounts',
    providerUserIdColumn: 'github_user_id',
    accountIdColumn: 'id',
    authorizationAccountColumn: 'github_account_id',
    emailColumn: 'github_user_email_address',
    dataColumn: 'github_user_data',
  },
  linkedin: {
    table: 'linkedin_accounts',
    providerUserIdColumn: 'linkedin_user_id',
    accountIdColumn: 'id',
    authorizationAccountColumn: 'linkedin_account_id',
    emailColumn: 'linkedin_user_email_address',
    dataColumn: 'linkedin_user_data',
  },
  microsoft: {
    table: 'microsoft_accounts',
    providerUserIdColumn: 'microsoft_user_id',
    accountIdColumn: 'id',
    authorizationAccountColumn: 'microsoft_account_id',
    emailColumn: 'microsoft_user_email_address',
    dataColumn: 'microsoft_user_data',
  },
  google: {
    table: 'google_accounts',
    providerUserIdColumn: 'google_user_id',
    accountIdColumn: 'id',
    authorizationAccountColumn: 'google_account_id',
    emailColumn: 'google_user_email_address',
    dataColumn: 'google_user_data',
  },
} as const satisfies Record<
  BrokerOAuthProvider,
  {
    table: string
    providerUserIdColumn: string
    accountIdColumn: 'id'
    authorizationAccountColumn: string
    emailColumn: string
    dataColumn: string
  }
>

export function getAuthorizationAccountIdentifiers(provider: BrokerOAuthProvider) {
  return authorizationAccountIdentifiers[provider]
}
