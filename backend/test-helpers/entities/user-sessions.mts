import { invalidateSessionValidity } from '@data-stores/valkey/session-validity'
import { upsertUserAgentString } from '@data-stores/psql/upsert-user-agent-string'
import { beginTransaction, read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 } from 'uuid'

/**
 * Stores the empty "unknown agent" row a metadata-free session refresh references. A route that
 * resolves it cold costs three user-agent statements; once any process has stored it, one.
 */
export async function ensureTestUnknownUserAgentString(): Promise<void> {
  await upsertUserAgentString('')
}

export async function insertTestUserSession(options: {
  userId: string
  sessionId?: string
  deviceId?: string
  deviceName?: string
  userAgent?: string
  ipAddress?: string | null
  expiresAt?: Date
  lastSeenAt?: Date
  revokedAt?: Date | null
  authOrigin?: 'web' | 'native'
}): Promise<{
  id: string
  user_id: string
  device_id: string
  authentication_origin: 'web' | 'native'
  device_name: string
  user_agent: string
  ip_address: string | null
  created_at: Date
  last_seen_at: Date
  expires_at: Date
  revoked_at: Date | null
}> {
  const sessionId = options.sessionId ?? v7()
  const deviceId = options.deviceId ?? v7()
  const deviceName = options.deviceName ?? 'Test device'
  const userAgent = options.userAgent ?? ''
  const expiresAt = options.expiresAt ?? new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
  const ipAddress = options.ipAddress === undefined ? null : options.ipAddress
  const revokedAt = options.revokedAt === undefined ? null : options.revokedAt

  await using transaction = await beginTransaction()
  const userAgentId = await upsertUserAgentString(userAgent, { query: transaction })
  const { rows } = await transaction(sql`/* insertTestUserSession */
    INSERT INTO user_sessions (
      id, user_id, device_id, authentication_origin, device_name, user_agent_string_id, ip_address, last_seen_at, expires_at, revoked_at
    )
    SELECT ${sessionId}, ${options.userId}, ${deviceId}, ${options.authOrigin ?? 'web'}, ${deviceName}, ${userAgentId},
      ${ipAddress}, ${options.lastSeenAt ?? new Date()}, ${expiresAt}, ${revokedAt}
    RETURNING id, user_id, device_id, authentication_origin, device_name,
      (SELECT user_agent FROM user_agent_strings WHERE id = user_sessions.user_agent_string_id) AS user_agent,
      ip_address, created_at,
      last_seen_at, expires_at, revoked_at
  `)
  await transaction.commit()

  return rows[0] as {
    id: string
    user_id: string
    device_id: string
    authentication_origin: 'web' | 'native'
    device_name: string
    user_agent: string
    ip_address: string | null
    created_at: Date
    last_seen_at: Date
    expires_at: Date
    revoked_at: Date | null
  }
}

export async function getTestUserSessionById(sessionId: string): Promise<{
  id: string
  user_id: string
  device_id: string
  authentication_origin: 'web' | 'native'
  device_name: string
  user_agent: string
  ip_address: string | null
  created_at: Date
  last_seen_at: Date
  expires_at: Date
  revoked_at: Date | null
} | null> {
  const { rows } = await read(
    sql`/* getTestUserSessionById */
    SELECT s.id, s.user_id, s.device_id, s.authentication_origin, s.device_name, ua.user_agent, s.ip_address,
      s.created_at, s.last_seen_at, s.expires_at, s.revoked_at
    FROM user_sessions s
    JOIN user_agent_strings ua ON ua.id = s.user_agent_string_id
    WHERE s.id = ${sessionId}
    LIMIT 1
  `,
  )
  return (
    (rows[0] as
      | {
          id: string
          user_id: string
          device_id: string
          authentication_origin: 'web' | 'native'
          device_name: string
          user_agent: string
          ip_address: string | null
          created_at: Date
          last_seen_at: Date
          expires_at: Date
          revoked_at: Date | null
        }
      | undefined) ?? null
  )
}

export async function getActiveTestUserSessions(userId: string): Promise<
  Array<{
    id: string
    user_id: string
    device_id: string
    device_name: string
    user_agent: string
    ip_address: string | null
    created_at: Date
    last_seen_at: Date
    expires_at: Date
    revoked_at: Date | null
  }>
> {
  const { rows } = await read(
    sql`/* getActiveTestUserSessions */
    SELECT s.id, s.user_id, s.device_id, s.device_name, ua.user_agent, s.ip_address,
      s.created_at, s.last_seen_at, s.expires_at, s.revoked_at
    FROM user_sessions s
    JOIN user_agent_strings ua ON ua.id = s.user_agent_string_id
    WHERE s.user_id = ${userId}
      AND s.revoked_at IS NULL
    ORDER BY s.last_seen_at DESC, s.id DESC
  `,
  )
  return rows as Array<{
    id: string
    user_id: string
    device_id: string
    device_name: string
    user_agent: string
    ip_address: string | null
    created_at: Date
    last_seen_at: Date
    expires_at: Date
    revoked_at: Date | null
  }>
}

export async function deleteTestUserSession(sessionId: string): Promise<void> {
  await write(sql`/* deleteTestUserSession */ DELETE FROM user_sessions WHERE id = ${sessionId}`)
  await invalidateSessionValidity([sessionId])
}

export async function expireTestUserSession(sessionId: string): Promise<void> {
  await write(
    sql`/* expireTestUserSession */ UPDATE user_sessions
      SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 second',
          device_token_issued_at = CASE WHEN device_token_issued_at IS NULL THEN NULL
            ELSE LEAST(device_token_issued_at, CURRENT_TIMESTAMP - INTERVAL '2 seconds') END
      WHERE id = ${sessionId}`,
  )
  await invalidateSessionValidity([sessionId])
}

export async function countTestUserAgentStrings(userAgent: string): Promise<number> {
  const { rows } = await read(
    sql`/* countTestUserAgentStrings */
    SELECT COUNT(*)::int AS count
    FROM user_agent_strings
    WHERE user_agent = ${userAgent}
  `,
  )
  return (rows[0] as { count: number }).count
}

export async function invalidateTestUserSession(
  sessionId: string,
  reason: 'revoked' | 'expired',
): Promise<void> {
  await write(sql`/* invalidateTestUserSession */ UPDATE user_sessions
    SET revoked_at = CASE WHEN ${reason} = 'revoked' THEN clock_timestamp() ELSE revoked_at END,
        expires_at = CASE WHEN ${reason} = 'expired' THEN clock_timestamp() ELSE expires_at END
    WHERE id = ${sessionId}`)
  await invalidateSessionValidity([sessionId])
}
