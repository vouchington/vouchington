import { randomUUID } from 'node:crypto'
import { v7 as uuidv7 } from 'uuid'
import { beginTransaction, read, write, type QueryExecutor } from '@data-stores/psql'

/** Synthetic consent with an old event clock and a real live grant/retained identity. */
export async function createTestOldOAuthConsent(input: {
  userId: string
  clientId: string
  occurredAt: Date
}): Promise<{ eventId: string; grantId: string }> {
  const grantId = uuidv7()
  const eventId = uuidv7({ msecs: input.occurredAt.getTime() })
  await write(
    `/* createTestOldOAuthConsent grant */ INSERT INTO oauth_grants
       (id, user_id, client_id, resource, scopes)
     SELECT $1, $2, client.id, 'https://test.voucha.ai/mcp', ARRAY['mcp.user:read']::api_scopes[]
     FROM oauth_clients client WHERE client.client_identifier = $3`,
    [grantId, input.userId, input.clientId],
  )
  await write(
    `/* createTestOldOAuthConsent event */ INSERT INTO oauth_authorization_server_events
       (id, event_type, authorization_request_id, user_id, client_id, grant_id, resource, scopes)
     SELECT $1, 'consent_approved', $2, $3, client.id, $4,
       'https://test.voucha.ai/mcp', ARRAY['mcp.user:read']::api_scopes[]
     FROM oauth_clients client WHERE client.client_identifier = $5`,
    [eventId, randomUUID(), input.userId, grantId, input.clientId],
  )
  return { eventId, grantId }
}

/** Both transactions hold the same client SHARE lock before their first distinct grant inserts. */
export async function createConcurrentTestFirstOAuthGrants(
  publicClientId: string,
  userIds: readonly [string, string],
): Promise<{ grantCount: number; markerCount: number }> {
  const { rows: clients } = await read<{ id: string }>(
    `/* createConcurrentTestFirstOAuthGrants:client */ SELECT id FROM oauth_clients
     WHERE client_identifier = $1::text`,
    [publicClientId],
  )
  const clientId = clients[0]?.id
  if (!clientId) throw new Error('OAuth client for concurrent first grants is missing')
  await using first = await beginTransaction()
  await using second = await beginTransaction()
  await Promise.all(
    [first, second].map(async query => {
      await query(
        `/* createConcurrentTestFirstOAuthGrants:share */ SELECT id FROM oauth_clients
         WHERE id = $1::uuid FOR SHARE`,
        [clientId],
      )
    }),
  )
  const results = await Promise.allSettled(
    [first, second].map(async (query, index) => {
      try {
        await query(
          `/* createConcurrentTestFirstOAuthGrants:insert */ INSERT INTO oauth_grants
             (user_id, client_id, resource, scopes)
           VALUES ($1::uuid, $2::uuid, 'https://test.voucha.ai/mcp',
             ARRAY['mcp.user:read']::api_scopes[])`,
          [userIds[index], clientId],
        )
        await query.commit()
      } catch (err) {
        await query.rollback()
        throw err
      }
    }),
  )
  const failure = results.find(result => result.status === 'rejected')
  if (failure?.status === 'rejected') throw failure.reason
  const { rows } = await read<{ grant_count: number; marker_count: number }>(
    `/* createConcurrentTestFirstOAuthGrants:counts */ SELECT
       (SELECT count(*)::integer FROM oauth_grants WHERE client_id = $1::uuid
         AND user_id = ANY($2::uuid[])) AS grant_count,
       (SELECT count(*)::integer FROM oauth_client_grant_markers
         WHERE client_id = $1::uuid) AS marker_count`,
    [clientId, userIds],
  )
  return { grantCount: rows[0]!.grant_count, markerCount: rows[0]!.marker_count }
}

export async function deleteTestOldOAuthConsent(eventId: string, cutoff: Date): Promise<void> {
  await using query = await beginTransaction()
  await query(
    `/* deleteTestOldOAuthConsent */ SELECT set_config('app.oauth_event_retention_cutoff', $1, true)`,
    [cutoff.toISOString()],
  )
  await query(
    `/* deleteTestOldOAuthConsent */ DELETE FROM oauth_authorization_server_events WHERE id = $1`,
    [eventId],
  )
  await query.commit()
}

export async function setTestOAuthGrantEnd(grantId: string, endedAt: Date): Promise<void> {
  await write(`/* setTestOAuthGrantEnd */ UPDATE oauth_grants SET revoked_at = $2 WHERE id = $1`, [
    grantId,
    endedAt,
  ])
}

export async function backdateTestOAuthGrantEnd(grantId: string, endedAt: Date): Promise<void> {
  await write(
    `/* backdateTestOAuthGrantEnd */ UPDATE oauth_grant_retention_anchors SET ended_at = $2 WHERE id = $1`,
    [grantId, endedAt],
  )
}

export async function deleteTestOAuthGrant(grantId: string): Promise<void> {
  await write(`/* deleteTestOAuthGrant */ DELETE FROM oauth_grants WHERE id = $1`, [grantId])
}

export async function oauthConsentExists(eventId: string): Promise<boolean> {
  const result = await read(
    `/* oauthConsentExists */ SELECT 1 FROM oauth_authorization_server_events WHERE id = $1`,
    [eventId],
  )
  return result.rows.length > 0
}

/** Confirms repeated native mints reuse one live grant without leaving proposed-id anchors. */
export async function getTestNativeGrantRetentionCounts(userId: string, sessionId: string) {
  const result = await read<{
    grant_count: number
    anchor_count: number
    mint_count: number
    distinct_mint_grants: number
  }>(
    `/* getTestNativeGrantRetentionCounts */ SELECT
       (SELECT count(*)::integer FROM oauth_grants WHERE user_id = $1 AND session_id = $2) AS grant_count,
       (SELECT count(*)::integer FROM oauth_grant_retention_anchors WHERE user_id = $1) AS anchor_count,
       (SELECT count(*)::integer FROM oauth_native_session_token_mints WHERE user_id = $1 AND session_id = $2) AS mint_count,
       (SELECT count(DISTINCT grant_id)::integer FROM oauth_native_session_token_mints
        WHERE user_id = $1 AND session_id = $2) AS distinct_mint_grants`,
    [userId, sessionId],
  )
  return result.rows[0]
}

export async function getTestNativeGrantRetentionState(userId: string, sessionId: string) {
  const result = await read<{ id: string; ended_at: Date | null }>(
    `/* getTestNativeGrantRetentionState */ SELECT oauth_grant.id, anchor.ended_at
     FROM oauth_grants oauth_grant
     JOIN oauth_grant_retention_anchors anchor ON anchor.id = oauth_grant.id
     WHERE oauth_grant.user_id = $1 AND oauth_grant.session_id = $2`,
    [userId, sessionId],
  )
  return result.rows[0]
}

export async function insertTestNativeMintAudit(
  userId: string,
  occurredAt: Date,
  query: QueryExecutor = write,
): Promise<string> {
  const id = uuidv7({ msecs: occurredAt.getTime() })
  await query(
    `/* insertTestNativeMintAudit */ INSERT INTO oauth_native_session_token_mints
       (id, user_id, client_id, grant_id, session_id, access_token_id, attestation_status)
     VALUES ($1, $2, $3, $4, $5, $6, 'unattested')`,
    [id, userId, randomUUID(), randomUUID(), randomUUID(), randomUUID()],
  )
  return id
}

export async function testNativeMintAuditExists(id: string): Promise<boolean> {
  const result = await read(
    `/* testNativeMintAuditExists */ SELECT 1 FROM oauth_native_session_token_mints WHERE id = $1`,
    [id],
  )
  return result.rows.length > 0
}

export async function deleteTestNativeMintAudit(id: string): Promise<void> {
  await write(
    `/* deleteTestNativeMintAudit */ DELETE FROM oauth_native_session_token_mints WHERE id = $1`,
    [id],
  )
}

export async function deleteTestNativeMintAuditForRetention(
  id: string,
  cutoff: Date,
): Promise<void> {
  await using query = await beginTransaction()
  await query(
    `/* deleteTestNativeMintAuditForRetention */ SELECT set_config('app.oauth_native_mint_retention_cutoff', $1, true)`,
    [cutoff.toISOString()],
  )
  await query(
    `/* deleteTestNativeMintAuditForRetention */ DELETE FROM oauth_native_session_token_mints WHERE id = $1`,
    [id],
  )
  await query.commit()
}
