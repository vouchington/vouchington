/**
 * Email address entity helpers
 */

import { read, write, beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { bindReAuthEmailCodeRequestSlot } from '../../services/users/email-auth-rate-limits.mts'
import {
  hashEmailLoginToken,
  type EmailAuthenticationScope,
} from '../../services/users/email-authentication-scope.mts'
import { upsertTestEmailDomainHostnameId, upsertTestHostnameId } from './email-domain-hostname.mts'

/**
 * Insert a verified email address for a user into user_email_addresses.
 * This simulates a user who has completed email verification.
 */
export async function addVerifiedEmailForUser(
  userId: string,
  email: string,
  isPrimary: boolean | null = false,
): Promise<void> {
  const emailDomainHostnameId = await upsertTestEmailDomainHostnameId(email)
  await write(
    sql`/* addVerifiedEmailForUser */
    INSERT INTO user_email_addresses (user_id, email_address, email_domain_hostname_id, is_primary)
    VALUES (${userId}, ${email}, ${emailDomainHostnameId}, ${isPrimary})
    ON CONFLICT (user_id, email_address) DO NOTHING
  `,
  )
}

export async function setTestUserEmailAddressId(
  userId: string,
  email: string,
  id: string,
): Promise<void> {
  await write(
    sql`/* setTestUserEmailAddressId */
      UPDATE user_email_addresses SET id = ${id}
      WHERE user_id = ${userId} AND email_address = ${email}`,
  )
}

/**
 * Give a user exclusive primary ownership of an email address, evicting any
 * other user currently holding it as primary. Used in seed-collision tests.
 */
export async function setPrimaryEmailForUser(userId: string, email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase()
  {
    await using transaction = await beginTransaction()
    const query = transaction
    const emailDomainHostnameId = await upsertTestEmailDomainHostnameId(normalizedEmail, { query })
    await write(
      sql`/* setPrimaryEmailForUser */
        UPDATE user_email_addresses SET is_primary = FALSE WHERE user_id = ${userId}
      `,
      { query },
    )
    await write(
      sql`/* setPrimaryEmailForUser */
        UPDATE user_email_addresses SET is_primary = FALSE WHERE email_address = ${normalizedEmail}
      `,
      { query },
    )
    await write(
      sql`/* setPrimaryEmailForUser */
        INSERT INTO user_email_addresses (user_id, email_address, email_domain_hostname_id, is_primary)
        VALUES (${userId}, ${normalizedEmail}, ${emailDomainHostnameId}, TRUE)
        ON CONFLICT (user_id, email_address) DO UPDATE SET
          email_domain_hostname_id = EXCLUDED.email_domain_hostname_id,
          is_primary = TRUE
      `,
      { query },
    )
    await transaction.commit()
  }
}

/**
 * Insert a disposable email domain into the blacklist and add a corresponding
 * email address to user_email_addresses for a user. The domain blacklist source
 * is created with type='email' to mark it as a disposable email domain source.
 */
export async function addDisposableEmailForUser(
  userId: string,
  email: string,
  domain: string,
): Promise<void> {
  const { rows: sourceRows } = await write(
    sql`/* addDisposableEmailForUser:source */
    INSERT INTO domain_blocklist_sources (type, name, url)
    VALUES ('email'::domain_blocklist_types, 'test-disposable-email', 'https://example.com/list.txt')
    ON CONFLICT (name) DO UPDATE SET type = EXCLUDED.type, url = EXCLUDED.url
    RETURNING id
  `,
  )
  const sourceId = sourceRows[0].id
  const blockedHostnameId = await upsertTestHostnameId(domain, {}, 'private_email')

  await write(
    sql`/* addDisposableEmailForUser:domain */
    INSERT INTO blocklisted_domains (source_id, domain, url_hostname_id)
    VALUES (${sourceId}, ${domain}, ${blockedHostnameId})
    ON CONFLICT (domain, source_id) DO NOTHING
  `,
  )

  const emailDomainHostnameId = await upsertTestEmailDomainHostnameId(email)
  await write(
    sql`/* addDisposableEmailForUser:email */
    INSERT INTO user_email_addresses (user_id, email_address, email_domain_hostname_id, is_primary)
    VALUES (${userId}, ${email}, ${emailDomainHostnameId}, false)
    ON CONFLICT (user_id, email_address) DO NOTHING
  `,
  )
}

/**
 * Add a disposable email domain to the blacklist without adding a user_email_addresses row.
 */
export async function addDisposableDomain(domain: string): Promise<void> {
  const { rows: sourceRows } = await write(
    sql`/* addDisposableDomain:source */
    INSERT INTO domain_blocklist_sources (type, name, url)
    VALUES ('email'::domain_blocklist_types, 'test-disposable-email', 'https://example.com/list.txt')
    ON CONFLICT (name) DO UPDATE SET type = EXCLUDED.type, url = EXCLUDED.url
    RETURNING id
  `,
  )
  const sourceId = sourceRows[0].id
  const blockedHostnameId = await upsertTestHostnameId(domain, {}, 'private_email')

  await write(
    sql`/* addDisposableDomain:domain */
    INSERT INTO blocklisted_domains (source_id, domain, url_hostname_id)
    VALUES (${sourceId}, ${domain}, ${blockedHostnameId})
    ON CONFLICT (domain, source_id) DO NOTHING
  `,
  )
}

/**
 * Insert email address login token directly into database (for testing).
 * The raw token is normalized and hashed before storage, matching production verification.
 * A pending re-authentication code also takes over the session's resend slot, as a sent code does,
 * so using it lets the next confirmation send at once.
 */
export async function insertEmailAddressLoginToken(
  emailAddress: string,
  token: string,
  consumed: boolean = false,
  scope: EmailAuthenticationScope = { purpose: 'login' },
): Promise<void> {
  const sessionId = scope.purpose === 're_auth' ? scope.session.sid : null
  const currentUserId = scope.purpose === 're_auth' ? scope.currentUserId : null
  const hashed = hashEmailLoginToken(token.toUpperCase(), scope)
  // A pending login or reauthentication code is unique. Invalidate the previous one in
  // the same statement, matching createEmailAddressLoginToken, so a retry can issue
  // a replacement. A consumed row does not take that slot and leaves a pending code.
  await write(
    sql`/* insertEmailAddressLoginToken */
    WITH invalidated_tokens AS (
      UPDATE email_address_login_tokens SET invalidated_at = CURRENT_TIMESTAMP
      WHERE NOT ${consumed}
        AND purpose = ${scope.purpose}
        AND consumed_at IS NULL
        AND invalidated_at IS NULL
        AND ((${scope.purpose} = 'login' AND email_address = ${emailAddress})
          OR (${scope.purpose} = 're_auth' AND reauthentication_session_id = ${sessionId}))
      RETURNING id
    )
    INSERT INTO email_address_login_tokens (email_address, token, consumed_at, purpose, user_id, reauthentication_session_id)
    SELECT ${emailAddress}, ${hashed}, CASE WHEN ${consumed} THEN CURRENT_TIMESTAMP ELSE NULL END,
      ${scope.purpose}, ${currentUserId}, ${sessionId}
    FROM (SELECT COUNT(*) FROM invalidated_tokens) AS completed_invalidation
  `,
  )
  if (scope.purpose === 're_auth' && !consumed) {
    await bindReAuthEmailCodeRequestSlot(scope.session.sid, hashed)
  }
}

export async function getLatestEmailAddressLoginTokenHash(
  emailAddress: string,
): Promise<string | null> {
  const { rows } = await read(
    sql`/* getLatestEmailAddressLoginTokenHash */
    SELECT token
    FROM email_address_login_tokens
    WHERE email_address = ${emailAddress}
    ORDER BY id DESC
    LIMIT 1
  `,
  )
  return (rows[0]?.token as string | null) ?? null
}
