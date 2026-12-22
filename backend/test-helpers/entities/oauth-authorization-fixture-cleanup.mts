import { write, type QueryExecutor } from '@data-stores/psql'

const cleanupOrder = ['github', 'facebook', 'x', 'linkedin', 'microsoft', 'google'] as const
type AccountKey = `${(typeof cleanupOrder)[number]}UserIds`

export async function deleteTestOAuthAuthorizationFixtures(
  fixtures: Partial<Record<AccountKey, string[]>> & {
    authorizationIds?: string[]
    userIds?: string[]
  },
  query: QueryExecutor = write,
): Promise<void> {
  if (fixtures.authorizationIds?.length) {
    await query(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM oauth_authorizations
     WHERE id = ANY($1::uuid[])`,
      [fixtures.authorizationIds],
    )
  }
  for (const provider of cleanupOrder) {
    const ids = fixtures[`${provider}UserIds`]
    if (!ids?.length) continue
    await query(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM ${provider}_accounts
     WHERE ${provider}_user_id = ANY($1::text[])`,
      [ids],
    )
  }
  if (fixtures.userIds?.length) {
    await query(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM users
     WHERE id = ANY($1::uuid[])`,
      [fixtures.userIds],
    )
  }
}
