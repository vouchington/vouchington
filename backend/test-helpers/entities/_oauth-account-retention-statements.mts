import type { OAuthProvider } from './_oauth-config-support.mts'

export function setOAuthAccountRetentionTimeStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* setOAuthAccountRetentionTime */ UPDATE facebook_accounts SET id = $1, unlinked_at = $3 WHERE facebook_user_id = $2`
    case 'apple':
      return `/* setOAuthAccountRetentionTime */ UPDATE apple_accounts SET id = $1, unlinked_at = $3 WHERE apple_user_id = $2`
    case 'google':
      return `/* setOAuthAccountRetentionTime */ UPDATE google_accounts SET id = $1, unlinked_at = $3 WHERE google_user_id = $2`
    case 'x':
      return `/* setOAuthAccountRetentionTime */ UPDATE x_accounts SET id = $1, unlinked_at = $3 WHERE x_user_id = $2`
    case 'linkedin':
      return `/* setOAuthAccountRetentionTime */ UPDATE linkedin_accounts SET created_at = $1, unlinked_at = $3 WHERE linkedin_user_id = $2`
    case 'microsoft':
      return `/* setOAuthAccountRetentionTime */ UPDATE microsoft_accounts SET id = $1, unlinked_at = $3 WHERE microsoft_user_id = $2`
    case 'github':
      return `/* setOAuthAccountRetentionTime */ UPDATE github_accounts SET id = $1, unlinked_at = $3 WHERE github_user_id = $2`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export function getOAuthAccountCreatedAtStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* getOAuthAccountCreatedAt */ SELECT created_at FROM facebook_accounts WHERE facebook_user_id = $1`
    case 'apple':
      return `/* getOAuthAccountCreatedAt */ SELECT created_at FROM apple_accounts WHERE apple_user_id = $1`
    case 'google':
      return `/* getOAuthAccountCreatedAt */ SELECT created_at FROM google_accounts WHERE google_user_id = $1`
    case 'x':
      return `/* getOAuthAccountCreatedAt */ SELECT created_at FROM x_accounts WHERE x_user_id = $1`
    case 'linkedin':
      return `/* getOAuthAccountCreatedAt */ SELECT created_at FROM linkedin_accounts WHERE linkedin_user_id = $1`
    case 'microsoft':
      return `/* getOAuthAccountCreatedAt */ SELECT created_at FROM microsoft_accounts WHERE microsoft_user_id = $1`
    case 'github':
      return `/* getOAuthAccountCreatedAt */ SELECT created_at FROM github_accounts WHERE github_user_id = $1`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export function getOAuthAccountUnlinkedAtStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* getOAuthAccountUnlinkedAt */ SELECT unlinked_at FROM facebook_accounts WHERE facebook_user_id = $1`
    case 'apple':
      return `/* getOAuthAccountUnlinkedAt */ SELECT unlinked_at FROM apple_accounts WHERE apple_user_id = $1`
    case 'google':
      return `/* getOAuthAccountUnlinkedAt */ SELECT unlinked_at FROM google_accounts WHERE google_user_id = $1`
    case 'x':
      return `/* getOAuthAccountUnlinkedAt */ SELECT unlinked_at FROM x_accounts WHERE x_user_id = $1`
    case 'linkedin':
      return `/* getOAuthAccountUnlinkedAt */ SELECT unlinked_at FROM linkedin_accounts WHERE linkedin_user_id = $1`
    case 'microsoft':
      return `/* getOAuthAccountUnlinkedAt */ SELECT unlinked_at FROM microsoft_accounts WHERE microsoft_user_id = $1`
    case 'github':
      return `/* getOAuthAccountUnlinkedAt */ SELECT unlinked_at FROM github_accounts WHERE github_user_id = $1`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export function backdateOAuthAccountUnlinkedAtStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* backdateOAuthAccountUnlinkedAt */ UPDATE facebook_accounts SET unlinked_at = $1 WHERE facebook_user_id = $2`
    case 'apple':
      return `/* backdateOAuthAccountUnlinkedAt */ UPDATE apple_accounts SET unlinked_at = $1 WHERE apple_user_id = $2`
    case 'google':
      return `/* backdateOAuthAccountUnlinkedAt */ UPDATE google_accounts SET unlinked_at = $1 WHERE google_user_id = $2`
    case 'x':
      return `/* backdateOAuthAccountUnlinkedAt */ UPDATE x_accounts SET unlinked_at = $1 WHERE x_user_id = $2`
    case 'linkedin':
      return `/* backdateOAuthAccountUnlinkedAt */ UPDATE linkedin_accounts SET unlinked_at = $1 WHERE linkedin_user_id = $2`
    case 'microsoft':
      return `/* backdateOAuthAccountUnlinkedAt */ UPDATE microsoft_accounts SET unlinked_at = $1 WHERE microsoft_user_id = $2`
    case 'github':
      return `/* backdateOAuthAccountUnlinkedAt */ UPDATE github_accounts SET unlinked_at = $1 WHERE github_user_id = $2`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export function oauthAccountExistsByProviderUserIdStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* oauthAccountExistsByProviderUserId */ SELECT facebook_user_id FROM facebook_accounts WHERE facebook_user_id = $1`
    case 'apple':
      return `/* oauthAccountExistsByProviderUserId */ SELECT apple_user_id FROM apple_accounts WHERE apple_user_id = $1`
    case 'google':
      return `/* oauthAccountExistsByProviderUserId */ SELECT google_user_id FROM google_accounts WHERE google_user_id = $1`
    case 'x':
      return `/* oauthAccountExistsByProviderUserId */ SELECT x_user_id FROM x_accounts WHERE x_user_id = $1`
    case 'linkedin':
      return `/* oauthAccountExistsByProviderUserId */ SELECT linkedin_user_id FROM linkedin_accounts WHERE linkedin_user_id = $1`
    case 'microsoft':
      return `/* oauthAccountExistsByProviderUserId */ SELECT microsoft_user_id FROM microsoft_accounts WHERE microsoft_user_id = $1`
    case 'github':
      return `/* oauthAccountExistsByProviderUserId */ SELECT github_user_id FROM github_accounts WHERE github_user_id = $1`
    default:
      throw new Error('Invalid OAuth provider')
  }
}
