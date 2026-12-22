import { v7 as uuidv7 } from 'uuid'
import type { TransactionQuery } from '../data-stores/psql/index.mts'
import { encryptSecret } from '../modules/token-secrets/index.mts'

/** Start a rollback-scoped friend sweep at the first timestamp in its fixture's window. */
export async function positionTestGithubFriendRetentionCursor(
  query: TransactionQuery,
  start: Date,
): Promise<void> {
  await query(
    `/* positionTestGithubFriendRetentionCursor */
     INSERT INTO security_retention_cleanup_cursors (source, cursor_at, cursor_id)
     VALUES ('github_friends', $1::timestamptz, '00000000-0000-7000-8000-000000000000')
     ON CONFLICT (source) DO UPDATE SET cursor_at = EXCLUDED.cursor_at, cursor_id = EXCLUDED.cursor_id`,
    [start],
  )
}

/** Scope a committed ID-based sweep to an owned window while restoring its shared cursor. */
export async function withTestSecurityRetentionPosition<Result>(
  query: TransactionQuery,
  source: 'copyright_rationales_attempts' | 'oauth_events' | 'oauth_native_mints',
  beforeId: string,
  sweep: () => Promise<Result>,
): Promise<Result> {
  const { rows: prior } = await query<{
    existed: boolean
    cursor_at: string | null
    cursor_id: string | null
  }>(
    `/* scopeTestSecurityRetentionPosition */
     INSERT INTO security_retention_cleanup_cursors (source, cursor_at, cursor_id)
     VALUES ($2::security_retention_sources, uuid_extract_timestamp($1::uuid), $1::uuid)
     ON CONFLICT (source) DO UPDATE SET cursor_at = EXCLUDED.cursor_at, cursor_id = EXCLUDED.cursor_id
     RETURNING OLD.source IS NOT NULL AS existed, OLD.cursor_at::text AS cursor_at, OLD.cursor_id`,
    [beforeId, source],
  )
  const result = await sweep()
  const original = prior[0]
  if (original?.existed)
    await query(
      `/* restoreTestSecurityRetentionPosition */
       UPDATE security_retention_cleanup_cursors SET cursor_at = $1::timestamptz, cursor_id = $2::uuid
       WHERE source = $3::security_retention_sources`,
      [original.cursor_at, original.cursor_id, source],
    )
  else
    await query(
      `/* removeTestSecurityRetentionPosition */
       DELETE FROM security_retention_cleanup_cursors WHERE source = $1::security_retention_sources`,
      [source],
    )
  return result
}

/** Creates aged denied consent against a real pending request and registered client. */
export async function insertTestOldDeniedOAuthEvent(
  query: TransactionQuery,
  input: { userId: string; requestId: string; occurredAt: Date },
): Promise<string> {
  const id = uuidv7({ msecs: input.occurredAt.getTime() })
  const result = await query(
    `/* insertTestOldDeniedOAuthEvent */
     INSERT INTO oauth_authorization_server_events
       (id, event_type, authorization_request_id, user_id, client_id, resource, scopes)
     SELECT $1::uuid, 'consent_denied', request.id, request.user_id,
       request.client_id, request.resource, request.scopes
     FROM oauth_authorization_requests request
     JOIN oauth_clients client ON client.id = request.client_id
     WHERE request.id = $2::uuid AND request.user_id = $3::uuid`,
    [id, input.requestId, input.userId],
  )
  if (result.rowCount !== 1) throw new Error('Pending OAuth request missing')
  return id
}

export async function positionTestOAuthRetentionCursor(
  query: TransactionQuery,
  source: 'oauth_events' | 'oauth_native_mints',
  beforeId: string,
): Promise<void> {
  await query(
    `/* positionTestOAuthRetentionCursor */
     INSERT INTO security_retention_cleanup_cursors (source, cursor_at, cursor_id)
     VALUES ($2::security_retention_sources, uuid_extract_timestamp($1::uuid), $1::uuid)
     ON CONFLICT (source) DO UPDATE SET cursor_at = EXCLUDED.cursor_at, cursor_id = EXCLUDED.cursor_id`,
    [beforeId, source],
  )
}

export async function testOAuthEventExists(query: TransactionQuery, id: string): Promise<boolean> {
  const result = await query(
    `/* testOAuthEventExists */ SELECT 1 FROM oauth_authorization_server_events
     WHERE id = $1::uuid`,
    [id],
  )
  return result.rowCount === 1
}

export async function releaseTestOpenPreservationHold(
  query: TransactionQuery,
  accountUserId: string,
  releasedById: string,
): Promise<void> {
  const result = await query(
    `/* releaseTestOpenPreservationHold */
     UPDATE user_legal_preservation_holds
     SET released_at = CURRENT_TIMESTAMP, released_by_id = $2::uuid
     WHERE account_user_id = $1::uuid AND released_at IS NULL`,
    [accountUserId, releasedById],
  )
  if (result.rowCount !== 1) throw new Error('Open preservation hold missing')
}

/** Two independent attempted-decision rationales straddling a six-year cutoff. */
export async function insertTestRationaleAgePair(
  query: TransactionQuery,
  accountUserId: string,
  recordedById: string,
  olderAt: Date,
  youngerAt: Date,
): Promise<readonly [string, string]> {
  const olderId = uuidv7({ msecs: olderAt.getTime() })
  const youngerId = uuidv7({ msecs: youngerAt.getTime() })
  await query(
    `/* insertTestRationaleAgePair:rationales */
     INSERT INTO copyright_decision_rationales
       (id, account_user_id, recorded_by_id, tool_name, rationale_ciphertext)
     VALUES ($1::uuid, $3::uuid, $4::uuid,
       'reinstate_copyright_repeat_infringer', $5::text),
       ($2::uuid, $3::uuid, $4::uuid,
       'reinstate_copyright_repeat_infringer', $6::text)`,
    [
      olderId,
      youngerId,
      accountUserId,
      recordedById,
      encryptSecret('older rationale', `copyright-decision-rationale:${olderId}`),
      encryptSecret('younger rationale', `copyright-decision-rationale:${youngerId}`),
    ],
  )
  return [olderId, youngerId]
}

export async function testRationaleRetentionEligible(
  query: TransactionQuery,
  id: string,
  cutoffAt: Date,
): Promise<boolean> {
  const result = await query<{ eligible: boolean }>(
    `/* testRationaleRetentionEligible */
     SELECT fn_copyright_decision_rationale_retention_eligible(target, $2::timestamptz) AS eligible
     FROM copyright_decision_rationales target WHERE target.id = $1::uuid`,
    [id, cutoffAt],
  )
  if (!result.rows[0]) throw new Error('Copyright rationale missing')
  return result.rows[0].eligible
}
