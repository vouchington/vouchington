import { write } from '@data-stores/psql'

export async function deleteTestOAuthAuthorizationFixtures(fixtures: {
  authorizationIds?: string[]
  facebookUserIds?: string[]
  githubUserIds?: string[]
  xUserIds?: string[]
  linkedinUserIds?: string[]
  microsoftUserIds?: string[]
  googleUserIds?: string[]
  userIds?: string[]
}): Promise<void> {
  if (fixtures.authorizationIds?.length) {
    await write(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM oauth_authorizations
     WHERE id = ANY($1::uuid[])`,
      [fixtures.authorizationIds],
    )
  }
  if (fixtures.githubUserIds?.length) {
    await write(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM github_accounts
     WHERE github_user_id = ANY($1::text[])`,
      [fixtures.githubUserIds],
    )
  }
  if (fixtures.facebookUserIds?.length) {
    await write(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM facebook_accounts
     WHERE facebook_user_id = ANY($1::text[])`,
      [fixtures.facebookUserIds],
    )
  }
  if (fixtures.xUserIds?.length) {
    await write(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM x_accounts
     WHERE x_user_id = ANY($1::text[])`,
      [fixtures.xUserIds],
    )
  }
  if (fixtures.linkedinUserIds?.length) {
    await write(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM linkedin_accounts
     WHERE linkedin_user_id = ANY($1::text[])`,
      [fixtures.linkedinUserIds],
    )
  }
  if (fixtures.microsoftUserIds?.length) {
    await write(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM microsoft_accounts
     WHERE microsoft_user_id = ANY($1::text[])`,
      [fixtures.microsoftUserIds],
    )
  }
  if (fixtures.googleUserIds?.length) {
    await write(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM google_accounts
     WHERE google_user_id = ANY($1::text[])`,
      [fixtures.googleUserIds],
    )
  }
  if (fixtures.userIds?.length) {
    await write(
      `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM users
     WHERE id = ANY($1::uuid[])`,
      [fixtures.userIds],
    )
  }
}
