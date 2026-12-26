import { getPrivateUserByAny } from './get.mts'
import { beginTransaction, write } from '@data-stores/psql'
import type { QueryExecutor, QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import {
  connectOAuthAccountToUser,
  getOAuthAccountByProviderUserId,
  runOAuthAccountConnectionPostCommitEffects,
} from '@services/oauth-accounts'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import { createCodedError } from '@vouchington/sentry'
import { USER_CREATION_RACE } from '@modules/on-error/error-codes'
import type { PrivateUser, CreateUserOptions, GetUserOptions } from './types.mts'
import { resolveEmailDomainHostnameId } from '@services/email-address-validator/email-domain-context'

// Effective dates of the current consent documents.
// Update the relevant constant whenever a document is revised.
export const PRIVACY_POLICY_VERSION = '2026-04-27'
export const TERMS_OF_SERVICE_VERSION = '2026-10-13'

export const createUser = async ({
  oauthAccount,
  emailAddress,
  phoneNumber,
  referrerId,
}: CreateUserOptions & { referrerId?: string | null }): Promise<PrivateUser> => {
  if (oauthAccount) {
    await using query = await beginTransaction()
    // ast-grep-ignore: no-three-sequential-awaits -- create the user before linking OAuth and granting signup consents; finish both writes before loading the private user and committing
    const id = await createUserId({ query }, referrerId)
    await connectOAuthAccountToUser(
      oauthAccount.provider,
      id,
      oauthAccount.account.provider_user_id,
      { query },
    )
    await grantSignupConsents(id, query)
    const user = await getPrivateUserByAny(id, { query })
    assert(user, 500, 'User not found after creation')
    await query.commit()
    await runOAuthAccountConnectionPostCommitEffects(user.id)
    return user
  }

  if (emailAddress) {
    await using query = await beginTransaction()
    const existing = await getPrivateUserByAny(emailAddress, { query })
    if (existing) throw createCodedError(409, 'User creation race', USER_CREATION_RACE)

    const [id, emailDomainHostnameId] = await Promise.all([
      createUserId({ query }, referrerId),
      resolveEmailDomainHostnameId(emailAddress, { query }),
    ])
    const {
      rows: [userEmailAddress],
    } = await query(sql`/* createUser */
        INSERT INTO user_email_addresses (user_id, email_address, email_domain_hostname_id)
        VALUES (${id}, ${emailAddress}, ${emailDomainHostnameId})
        ON CONFLICT DO NOTHING
        RETURNING user_id
    `)
    if (!userEmailAddress) throw createCodedError(409, 'User creation race', USER_CREATION_RACE)
    await grantSignupConsents(id, query)
    const result = await getPrivateUserByAny(id, { query })
    assert(result, 500, 'User not found after creation')
    await query.commit()
    return result
  }

  if (phoneNumber) {
    await using query = await beginTransaction()
    const existing = await getPrivateUserByAny(phoneNumber, { query })
    if (existing) throw createCodedError(409, 'User creation race', USER_CREATION_RACE)

    const id = await createUserId({ query }, referrerId)
    const {
      rows: [userPhoneNumber],
    } = await query(sql`/* createUser */
        INSERT INTO user_phone_numbers (user_id, phone_number)
        VALUES (${id}, ${phoneNumber})
        ON CONFLICT DO NOTHING
        RETURNING user_id
    `)
    if (!userPhoneNumber) throw createCodedError(409, 'User creation race', USER_CREATION_RACE)
    await grantSignupConsents(id, query)
    const result = await getPrivateUserByAny(id, { query })
    assert(result, 500, 'User not found after creation')
    await query.commit()
    return result
  }

  throw createHttpError(
    400,
    'Cannot create user: no oauthAccount, emailAddress, or phoneNumber provided',
  )
}

export const getUser = async ({
  oauthAccount,
  emailAddress,
  phoneNumber,
  client,
}: GetUserOptions): Promise<PrivateUser | null> => {
  if (oauthAccount) {
    const account = await getOAuthAccountByProviderUserId(
      oauthAccount.provider,
      oauthAccount.account.provider_user_id,
    )
    return account?.user_id
      ? getPrivateUserByAny(account.user_id, { client, readOnly: false })
      : null
  }

  // A lagging replica could still give an address or number to the account that just gave it up.
  if (emailAddress) return getPrivateUserByAny(emailAddress, { client, readOnly: false })
  if (phoneNumber) return getPrivateUserByAny(phoneNumber, { client, readOnly: false })
  return null
}

async function createUserId(options: QueryOptions, referrerId?: string | null) {
  const { rows } = await write<{ id: string }>(
    sql`/* createUserId */
    INSERT INTO users (referrer_user_id)
    VALUES (${referrerId ?? null})
    RETURNING id
  `,
    options,
  )
  return rows[0].id
}

async function grantSignupConsents(userId: string, query: QueryExecutor): Promise<void> {
  await query(sql`/* grantSignupConsents */
    WITH revoked AS (
      UPDATE user_consents
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE user_id = ${userId}
        AND consent_type IN (${'privacy_policy'}, ${'terms_of_service'})
        AND revoked_at IS NULL
    )
    INSERT INTO user_consents (user_id, consent_type, version)
    VALUES
      (${userId}, ${'privacy_policy'}, ${PRIVACY_POLICY_VERSION}),
      (${userId}, ${'terms_of_service'}, ${TERMS_OF_SERVICE_VERSION})
  `)
}
