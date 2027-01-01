import { invalidate } from '@services/entity-cache/invalidate'
import type { QueryOptions } from '@data-stores/psql/types'
import {
  read,
  runWithTransaction,
  registerPostCommitAction,
  type TransactionQuery,
} from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { invalidateVerifiedEmailCache } from '@services/contribution-gating/email-verification'
import onError from '@modules/on-error'
import { enqueueOnUserUpdated } from '@queues/entity-listeners/enqueues'
import { assertUserHasSignInMethod } from '@services/oauth-accounts/sign-in-methods'
import { USER_EMAIL_ADDRESSES_MAX } from '@services/user-product-limits'

export type EmailAddress = {
  email_address: string
  is_primary: boolean
  created_at: Date
}

async function makeEmailAddressPrimary(
  query: TransactionQuery,
  userId: string,
  normalizedEmail: string,
): Promise<boolean> {
  const { rows } = await query(sql`/* setPrimaryEmailAddress */
    WITH cleared AS (
      UPDATE user_email_addresses
      SET is_primary = FALSE
      WHERE user_id = ${userId}
        AND is_primary = TRUE
        AND email_address <> ${normalizedEmail}
        AND EXISTS (
          SELECT 1 FROM user_email_addresses target
          WHERE target.user_id = ${userId} AND target.email_address = ${normalizedEmail}
        )
      RETURNING 1
    ), done AS (
      SELECT count(*) AS n FROM cleared
    )
    UPDATE user_email_addresses
    SET is_primary = TRUE
    FROM done
    WHERE user_id = ${userId} AND email_address = ${normalizedEmail} AND done.n >= 0
    RETURNING email_address
  `)
  return rows.length > 0
}

export async function listEmailAddressesPage(
  userId: string,
  options: QueryOptions & { limit: number; after?: { tier: number; id: string } },
) {
  const query = sql`/* listEmailAddressesPage */
    SELECT id, email_address, COALESCE(is_primary, FALSE) AS is_primary, created_at
    FROM user_email_addresses
    WHERE user_id = ${userId}
  `
  if (options.after) {
    // A single comparison keeps the capped user slice in index order across tiers.
    query.append(
      sql` AND (-(is_primary::int), id) > (${-options.after.tier}::int, ${options.after.id}::uuid)`,
    )
  }
  query.append(
    sql` ORDER BY (is_primary::int) DESC, id ASC LIMIT ${Math.min(options.limit + 1, USER_EMAIL_ADDRESSES_MAX)}`,
  )
  const { rows } = await read<EmailAddress & { id: string }>(query, options)
  return {
    results: rows.slice(0, options.limit),
    hasNextPage: rows.length > options.limit,
  }
}

export async function getPrimaryEmailAddress(userId: string): Promise<string | null> {
  const { rows } = await read<{ email_address: string }>(
    sql`/* getPrimaryEmailAddress */ SELECT email_address FROM user_email_addresses WHERE user_id = ${userId} ORDER BY (is_primary::int) DESC, id ASC LIMIT 1`,
  )
  return rows[0]?.email_address ?? null
}

export async function setPrimaryEmailAddress(
  userId: string,
  emailAddress: string,
  options: { query?: TransactionQuery } = {},
): Promise<void> {
  const normalized = emailAddress.toLowerCase().trim()
  await runWithTransaction(options.query, async query => {
    // lock-reason: prevents: updating email credentials during account erasure; writer: account deletion.
    await query(
      sql`/* setPrimaryEmailAddress */ SELECT fn_lock_active_user_for_mutation(${userId})`,
    )
    const updated = await makeEmailAddressPrimary(query, userId, normalized)
    assert(updated, 404, 'Email address not found')
    registerEmailAddressPostCommitEffects(userId, query)
  })
}

export async function removeEmailAddress(
  userId: string,
  emailAddress: string,
  options: { query?: TransactionQuery } = {},
): Promise<void> {
  const normalized = emailAddress.toLowerCase().trim()

  await runWithTransaction(options.query, async query => {
    // lock-reason: prevents: changing sign-in credentials during account erasure; writer: account deletion.
    await query(sql`/* removeEmailAddress */ SELECT fn_lock_active_user_for_mutation(${userId})`)

    // lock-reason: prevents: removing an address promoted after the primary check; writer: setPrimaryEmailAddress.
    const { rows } = await query<{
      email_address: string
      is_primary: boolean
      has_other_email: boolean
    }>(
      sql`/* removeEmailAddress */
      SELECT email_address, is_primary, EXISTS (
        SELECT 1 FROM user_email_addresses other
        WHERE other.user_id = ${userId} AND other.email_address <> ${normalized}
      ) AS has_other_email
      FROM user_email_addresses
      WHERE user_id = ${userId} AND email_address = ${normalized}
      FOR UPDATE`,
    )
    const target = rows[0]
    assert(target, 404, 'Email address not found')

    assert(
      !target.is_primary || !target.has_other_email,
      400,
      'Cannot remove your primary email address. Set another as primary first.',
    )

    await query(
      sql`/* removeEmailAddress */ DELETE FROM user_email_addresses WHERE user_id = ${userId} AND email_address = ${normalized}`,
    )
    await assertUserHasSignInMethod(userId, query)
    registerEmailAddressPostCommitEffects(userId, query)
  })
}

function registerEmailAddressPostCommitEffects(userId: string, query: TransactionQuery): void {
  registerPostCommitAction(query, async () => {
    await invalidate.users(userId)
    await invalidateVerifiedEmailCache(userId).catch(onError)
    void enqueueOnUserUpdated(userId)
  })
}
