import type { OAuthProvider } from './_oauth-config-support.mts'

export function insertTestOAuthAccountStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* insertTestOAuthAccount */
    INSERT INTO facebook_accounts (
      id,
      facebook_user_id,
      facebook_user_email_address,
      email_domain_hostname_id,
      facebook_user_data
    )
    VALUES (COALESCE($4::uuid, uuidv7()), $1, $2, $3, '{}')
    RETURNING
      user_id,
      facebook_user_id AS provider_user_id,
      id AS account_id,
      facebook_user_email_address AS provider_user_email_address,
      facebook_user_data AS provider_user_data
  `
    case 'apple':
      return `/* insertTestOAuthAccount */
    INSERT INTO apple_accounts (
      id,
      apple_user_id,
      apple_user_email_address,
      email_domain_hostname_id,
      apple_user_data
    )
    VALUES (COALESCE($4::uuid, uuidv7()), $1, $2, $3, '{}')
    RETURNING
      user_id,
      apple_user_id AS provider_user_id,
      id AS account_id,
      apple_user_email_address AS provider_user_email_address,
      apple_user_data AS provider_user_data
  `
    case 'google':
      return `/* insertTestOAuthAccount */
    INSERT INTO google_accounts (
      id,
      google_user_id,
      google_user_email_address,
      email_domain_hostname_id,
      google_user_data
    )
    VALUES (COALESCE($4::uuid, uuidv7()), $1, $2, $3, '{}')
    RETURNING
      user_id,
      google_user_id AS provider_user_id,
      id AS account_id,
      google_user_email_address AS provider_user_email_address,
      google_user_data AS provider_user_data
  `
    case 'x':
      return `/* insertTestOAuthAccount */
    INSERT INTO x_accounts (
      id,
      x_user_id,
      x_user_email_address,
      x_user_data
    )
    VALUES (COALESCE($3::uuid, uuidv7()), $1, $2, '{}')
    RETURNING
      user_id,
      x_user_id AS provider_user_id,
      id AS account_id,
      x_user_email_address AS provider_user_email_address,
      x_user_data AS provider_user_data
  `
    case 'linkedin':
      return `/* insertTestOAuthAccount */
    INSERT INTO linkedin_accounts (
      linkedin_user_id,
      linkedin_user_email_address,
      email_domain_hostname_id,
      linkedin_user_data
    )
    VALUES ($1, $2, $3, '{}')
    RETURNING
      user_id,
      linkedin_user_id AS provider_user_id,
      linkedin_user_email_address AS provider_user_email_address,
      linkedin_user_data AS provider_user_data
  `
    case 'microsoft':
      return `/* insertTestOAuthAccount */
    INSERT INTO microsoft_accounts (
      id,
      microsoft_user_id,
      microsoft_user_email_address,
      email_domain_hostname_id,
      microsoft_user_data
    )
    VALUES (COALESCE($4::uuid, uuidv7()), $1, $2, $3, '{}')
    RETURNING
      user_id,
      microsoft_user_id AS provider_user_id,
      id AS account_id,
      microsoft_user_email_address AS provider_user_email_address,
      microsoft_user_data AS provider_user_data
  `
    case 'github':
      return `/* insertTestOAuthAccount */
    INSERT INTO github_accounts (
      id,
      github_user_id,
      github_user_email_address,
      email_domain_hostname_id,
      github_user_data
    )
    VALUES (COALESCE($4::uuid, uuidv7()), $1, $2, $3, '{}')
    RETURNING
      user_id,
      github_user_id AS provider_user_id,
      id AS account_id,
      github_user_email_address AS provider_user_email_address,
      github_user_data AS provider_user_data
  `
    default:
      throw new Error('Invalid OAuth provider')
  }
}
