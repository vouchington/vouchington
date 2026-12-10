import { read } from '@data-stores/psql'
import type { OAuthProvider } from './_oauth-config-support.mts'

function ciphertextStatement(provider: OAuthProvider): string {
  switch (provider) {
    case 'facebook':
      return `/* getTestOAuthAccountCiphertexts */ SELECT access_token_ciphertext, NULL AS refresh_token_ciphertext
     FROM facebook_accounts
     WHERE facebook_user_id = $1`
    case 'apple':
      return `/* getTestOAuthAccountCiphertexts */ SELECT NULL AS access_token_ciphertext, NULL AS refresh_token_ciphertext
     FROM apple_accounts
     WHERE apple_user_id = $1`
    case 'google':
      return `/* getTestOAuthAccountCiphertexts */ SELECT NULL AS access_token_ciphertext, NULL AS refresh_token_ciphertext
     FROM google_accounts
     WHERE google_user_id = $1`
    case 'x':
      return `/* getTestOAuthAccountCiphertexts */ SELECT access_token_ciphertext, refresh_token_ciphertext
     FROM x_accounts
     WHERE x_user_id = $1`
    case 'linkedin':
      return `/* getTestOAuthAccountCiphertexts */ SELECT access_token_ciphertext, refresh_token_ciphertext
     FROM linkedin_accounts
     WHERE linkedin_user_id = $1`
    case 'microsoft':
      return `/* getTestOAuthAccountCiphertexts */ SELECT access_token_ciphertext, refresh_token_ciphertext
     FROM microsoft_accounts
     WHERE microsoft_user_id = $1`
    case 'github':
      return `/* getTestOAuthAccountCiphertexts */ SELECT access_token_ciphertext, refresh_token_ciphertext
     FROM github_accounts
     WHERE github_user_id = $1`
    default:
      throw new Error('Invalid OAuth provider')
  }
}

export async function getTestOAuthAccountCiphertexts(
  provider: OAuthProvider,
  providerUserId: string,
): Promise<{
  access_token_ciphertext: string | null
  refresh_token_ciphertext: string | null
} | null> {
  const { rows } = await read(ciphertextStatement(provider), [providerUserId])
  return (
    (rows[0] as
      | { access_token_ciphertext: string | null; refresh_token_ciphertext: string | null }
      | undefined) ?? null
  )
}
