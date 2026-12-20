import { read, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import assert from 'http-assert'
import createError from 'http-errors'
import sql from 'sql-template-strings'
import { isEmailAddress } from '@ts-shared/utils/validation-core'
import { isPhoneNumber, isUUID, isUsername, verifyPhoneNumber } from '@modules/utils'
import type { GetUserByAnyArgumentsOptions, PublicUser, PrivateUser } from './types.mts'

const getUserByAnyArguments = (
  string: string,
  options: GetUserByAnyArgumentsOptions = {},
): [string[] | null, string[] | null] => {
  if (!string) return [null, null]

  // OR
  const filters = []
  const values = []

  if (isUUID(string)) {
    filters.push(`id = $${values.push(string)}`)
  } else if (options.private && isEmailAddress(string)) {
    const normalizedEmail = string.toLowerCase()
    // Email authentication resolves only explicitly registered email identities.
    filters.push(`EXISTS (
      SELECT 1
      FROM user_email_addresses
      WHERE user_email_addresses.email_address = $${values.push(normalizedEmail)}
        AND user_email_addresses.user_id = users.id
    )`)
  } else if (isUsername(string)) {
    filters.push(`LOWER(username) = LOWER($${values.push(string)})`)
  } else if (options.private && isPhoneNumber(string)) {
    filters.push(`EXISTS (
      SELECT 1
      FROM user_phone_numbers
      WHERE user_phone_numbers.phone_number = $${values.push(verifyPhoneNumber(string))}
        AND user_phone_numbers.user_id = users.id
    )`)
  } else {
    throw createError(422, `Invalid user identifier: ${string}`)
  }

  if (filters.length === 0) return [null, null]
  return [['deleted_at IS NULL', `(${filters.join(' OR ')})`], values]
}

export const getPublicUserByAny = async (
  string: string,
  options: QueryOptions = {},
): Promise<PublicUser | null> => {
  const [filters, values] = getUserByAnyArguments(string, { private: false, ...options })
  if (!filters || !values) return null
  const query = options.readOnly === false ? write : read
  const { rows } = await query<PublicUser>(
    `/* getPublicUserByAny */
    WITH user_data AS (
      SELECT *
      FROM users
      WHERE ${filters.join(' AND ')}
      LIMIT 1
    )

    SELECT view_users_public.* FROM view_users_public
    JOIN user_data ON user_data.id = view_users_public.id
    LIMIT 1
  `,
    values,
    options,
  )
  return rows[0] || null
}

type PrivateUserRow = PrivateUser & { entitlement_ends_at_ms: number | null }

export const getPrivateUserRowByAny = async (
  string: string,
  options: QueryOptions = {},
): Promise<PrivateUserRow | null> => {
  const query = options.readOnly === false ? write : read
  // A scalar key keeps the private view from hashing every user for an ID lookup.
  if (isUUID(string)) {
    const { rows } = await query<PrivateUserRow>(
      sql`/* getPrivateUserByAny */
        SELECT view_users_private_cache.* FROM view_users_private_cache
        WHERE view_users_private_cache.id = (
          SELECT users.id FROM users WHERE users.id = ${string} AND deleted_at IS NULL
        )
        LIMIT 1`,
      options,
    )
    return rows[0] ?? null
  }
  const [filters, values] = getUserByAnyArguments(string, { private: true, ...options })
  if (!filters || !values) return null
  const { rows } = await query<PrivateUserRow>(
    `/* getPrivateUserByAny */
    WITH user_data AS (
      SELECT *
      FROM users
      WHERE ${filters.join(' AND ')}
      LIMIT 1
    )

    SELECT view_users_private_cache.* FROM view_users_private_cache
    JOIN user_data ON user_data.id = view_users_private_cache.id
    LIMIT 1
  `,
    values,
    options,
  )
  return rows[0] || null
}

export const getPrivateUserByAny = async (
  string: string,
  options: QueryOptions = {},
): Promise<PrivateUser | null> => {
  const row = await getPrivateUserRowByAny(string, options)
  if (!row) return null
  const { entitlement_ends_at_ms: _deadline, ...user } = row
  return user
}

// Route handlers must use these wrappers when the input comes from a :idOrSlug
// URL param. They reject email/phone identifiers to prevent enumeration attacks
// where response codes (403 vs 404) reveal whether a contact is registered.
// Authentication and contact-info services continue to call the underlying
// functions directly with pre-verified identifiers.

export const assertUserIdOrSlug = (idOrSlug: string): void => {
  if (isUUID(idOrSlug) || isUsername(idOrSlug)) return
  assert(!isEmailAddress(idOrSlug) && !isPhoneNumber(idOrSlug), 422, 'Invalid user identifier')
}

export const getPrivateUserByIdOrSlug = (
  idOrSlug: string,
  options: QueryOptions = {},
): Promise<PrivateUser | null> => {
  assertUserIdOrSlug(idOrSlug)
  return getPrivateUserByAny(idOrSlug, options)
}

export const getPublicUserByIdOrSlug = (
  idOrSlug: string,
  options: QueryOptions = {},
): Promise<PublicUser | null> => {
  assertUserIdOrSlug(idOrSlug)
  return getPublicUserByAny(idOrSlug, options)
}

let systemUser: PrivateUser | null = null
export const getSystemUser = async (): Promise<PrivateUser | null> => {
  if (systemUser) return systemUser
  const { rows } = await write<PrivateUser>(sql`/* getSystemUser */
    SELECT view_users_private.*
    FROM users
    JOIN view_users_private ON view_users_private.id = users.id
    WHERE users.username = 'system' AND users.platform_account_kind = 'system'
    LIMIT 1
  `)
  systemUser = rows[0] ?? null
  return systemUser
}

export async function getUserMarkdown(userId: string): Promise<{
  markdown: string | null
  lingua_rs_detected_language: string | null
} | null> {
  const { rows } = await read<{
    markdown: string | null
    lingua_rs_detected_language: string | null
  }>(
    sql`/* getUserMarkdown */ SELECT markdown, lingua_rs_detected_language FROM users WHERE id = ${userId} AND deleted_at IS NULL LIMIT 1`,
  )
  return rows[0] ?? null
}

export async function isFollowingUser(viewerId: string, targetId: string): Promise<boolean> {
  const { rows } = await read(
    sql`/* isFollowingUser */ SELECT 1 FROM relation__user__follow__user WHERE subject_id = ${viewerId} AND object_id = ${targetId} AND deleted_at IS NULL LIMIT 1`,
  )
  return rows.length > 0
}
