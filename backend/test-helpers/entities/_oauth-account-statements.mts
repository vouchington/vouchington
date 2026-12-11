import type { OAuthProvider } from './_oauth-config-support.mts'

export function getTestOAuthAccountEmailDomainHostnameIdStatement(
  provider: Exclude<OAuthProvider, 'x'>,
): string {
  switch (provider) {
    case 'facebook':
      return `/* getTestOAuthAccountEmailDomainHostnameId */
       SELECT email_domain_hostname_id FROM facebook_accounts
       WHERE facebook_user_id = $1`
    case 'apple':
      return `/* getTestOAuthAccountEmailDomainHostnameId */
       SELECT email_domain_hostname_id FROM apple_accounts
       WHERE apple_user_id = $1`
    case 'google':
      return `/* getTestOAuthAccountEmailDomainHostnameId */
       SELECT email_domain_hostname_id FROM google_accounts
       WHERE google_user_id = $1`
    case 'linkedin':
      return `/* getTestOAuthAccountEmailDomainHostnameId */
       SELECT email_domain_hostname_id FROM linkedin_accounts
       WHERE linkedin_user_id = $1`
    case 'microsoft':
      return `/* getTestOAuthAccountEmailDomainHostnameId */
       SELECT email_domain_hostname_id FROM microsoft_accounts
       WHERE microsoft_user_id = $1`
    case 'github':
      return `/* getTestOAuthAccountEmailDomainHostnameId */
       SELECT email_domain_hostname_id FROM github_accounts
       WHERE github_user_id = $1`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export function connectTestOAuthAccountStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* connectTestOAuthAccount */ UPDATE facebook_accounts SET user_id = $1 WHERE facebook_user_id = $2`
    case 'apple':
      return `/* connectTestOAuthAccount */ UPDATE apple_accounts SET user_id = $1 WHERE apple_user_id = $2`
    case 'google':
      return `/* connectTestOAuthAccount */ UPDATE google_accounts SET user_id = $1 WHERE google_user_id = $2`
    case 'x':
      return `/* connectTestOAuthAccount */ UPDATE x_accounts SET user_id = $1 WHERE x_user_id = $2`
    case 'linkedin':
      return `/* connectTestOAuthAccount */ UPDATE linkedin_accounts SET user_id = $1 WHERE linkedin_user_id = $2`
    case 'microsoft':
      return `/* connectTestOAuthAccount */ UPDATE microsoft_accounts SET user_id = $1 WHERE microsoft_user_id = $2`
    case 'github':
      return `/* connectTestOAuthAccount */ UPDATE github_accounts SET user_id = $1 WHERE github_user_id = $2`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export function setTestOAuthAccountDataStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* setTestOAuthAccountData */ UPDATE facebook_accounts SET facebook_user_data = $1 WHERE facebook_user_id = $2`
    case 'apple':
      return `/* setTestOAuthAccountData */ UPDATE apple_accounts SET apple_user_data = $1 WHERE apple_user_id = $2`
    case 'google':
      return `/* setTestOAuthAccountData */ UPDATE google_accounts SET google_user_data = $1 WHERE google_user_id = $2`
    case 'x':
      return `/* setTestOAuthAccountData */ UPDATE x_accounts SET x_user_data = $1 WHERE x_user_id = $2`
    case 'linkedin':
      return `/* setTestOAuthAccountData */ UPDATE linkedin_accounts SET linkedin_user_data = $1 WHERE linkedin_user_id = $2`
    case 'microsoft':
      return `/* setTestOAuthAccountData */ UPDATE microsoft_accounts SET microsoft_user_data = $1 WHERE microsoft_user_id = $2`
    case 'github':
      return `/* setTestOAuthAccountData */ UPDATE github_accounts SET github_user_data = $1 WHERE github_user_id = $2`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export function deleteTestOAuthAccountStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* deleteTestOAuthAccount */ DELETE FROM facebook_accounts WHERE facebook_user_id = $1`
    case 'apple':
      return `/* deleteTestOAuthAccount */ DELETE FROM apple_accounts WHERE apple_user_id = $1`
    case 'google':
      return `/* deleteTestOAuthAccount */ DELETE FROM google_accounts WHERE google_user_id = $1`
    case 'x':
      return `/* deleteTestOAuthAccount */ DELETE FROM x_accounts WHERE x_user_id = $1`
    case 'linkedin':
      return `/* deleteTestOAuthAccount */ DELETE FROM linkedin_accounts WHERE linkedin_user_id = $1`
    case 'microsoft':
      return `/* deleteTestOAuthAccount */ DELETE FROM microsoft_accounts WHERE microsoft_user_id = $1`
    case 'github':
      return `/* deleteTestOAuthAccount */ DELETE FROM github_accounts WHERE github_user_id = $1`
    default:
      throw new Error('Invalid OAuth provider')
  }
}
