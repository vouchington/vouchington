import { read } from '@data-stores/psql'

export async function getTestGitHubAccountCiphertexts(providerUserId: string) {
  const { rows } = await read<{
    access_token_ciphertext: string | null
    refresh_token_ciphertext: string | null
  }>(
    `/* getTestGitHubAccountCiphertexts */
     SELECT access_token_ciphertext, refresh_token_ciphertext
     FROM github_accounts
     WHERE github_user_id = $1`,
    [providerUserId],
  )
  return rows[0] ?? null
}
