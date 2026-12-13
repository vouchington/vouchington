import { randomBytes, randomUUID } from 'node:crypto'
import { v7 as uuidv7 } from 'uuid'
import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import { registerOAuthClient } from '../../services/oauth-authorization-server/clients.mts'

/** Append-only audit rows that name a user only through the retained identity root. */
export const retainedUserAuditReferences = [
  {
    table: 'post_clearance_changes',
    column: 'changed_by_id',
    constraint: 'post_clearance_changes_changed_by_id_fkey',
  },
  {
    table: 'post_moderation_dispositions',
    column: 'actor_user_id',
    constraint: 'post_moderation_dispositions_actor_user_id_fkey',
  },
  {
    table: 'oauth_authorization_server_events',
    column: 'user_id',
    constraint: 'oauth_authorization_server_events_user_id_fkey',
  },
  {
    table: 'mcp_call_audit_events',
    column: 'actor_user_id',
    constraint: 'mcp_call_audit_events_actor_user_id_fkey',
  },
] as const

/** Audit logs that reject deletes, so their rows cannot be removed to release a retained root. */
export const appendOnlyRetainedUserAuditTables: readonly RetainedUserAuditTable[] = [
  'oauth_authorization_server_events',
  'mcp_call_audit_events',
]

export type RetainedUserAuditTable = (typeof retainedUserAuditReferences)[number]['table']

/** Model a post clearance actor whose live user was already deleted. */
export async function attachRetainedPostClearanceActorForTest(postId: string): Promise<string> {
  await using query = await beginTransaction()
  const { rows: actors } = await query<{ id: string }>(
    `/* attachRetainedPostClearanceActorForTest:identity */
     INSERT INTO retained_user_identities (id) VALUES (uuidv7()) RETURNING id`,
  )
  const actorId = actors[0]!.id
  const { rowCount } = await query(
    `/* attachRetainedPostClearanceActorForTest:post */
     UPDATE posts SET clearance_changed_by_id = $1::uuid WHERE id = $2::uuid`,
    [actorId, postId],
  )
  if (rowCount !== 1) throw new Error('Retained post clearance actor needs one owned post')
  await query.commit()
  return actorId
}

/** `postId` scopes the post-owned audit rows; the OAuth and MCP audit rows carry no post. */
export async function insertTestRetainedUserAuditRow(
  query: QueryExecutor,
  table: RetainedUserAuditTable,
  actorId: string,
  postId: string,
): Promise<void> {
  if (table === 'post_clearance_changes') {
    await query(
      `/* insertTestRetainedUserAuditClearanceChange */
      INSERT INTO post_clearance_changes (post_id, change_type, changed_by_id)
      VALUES ($1, 'approve', $2)`,
      [postId, actorId],
    )
  } else if (table === 'post_moderation_dispositions') {
    await query(
      `/* insertTestRetainedUserAuditModerationDisposition */
      WITH version AS (
        INSERT INTO post_moderation_versions (post_id, content_sha256, policy_revision)
        VALUES ($1, $3, 'retained-user-audit-test') RETURNING id
      )
      INSERT INTO post_moderation_dispositions
        (version_id, source, disposition, reason_code, actor_user_id)
      SELECT id, 'staff', 'pass', 'staff_pass', $2 FROM version`,
      [postId, actorId, randomBytes(32)],
    )
  } else if (table === 'mcp_call_audit_events') {
    const client = await registerOAuthClient(
      {
        client_name: 'Retained user audit test',
        redirect_uris: ['http://127.0.0.1:31337/callback/retained-user-audit'],
        scope: 'mcp.user:read',
        token_endpoint_auth_method: 'none',
      },
      null,
      query,
    )
    await query(
      `/* insertTestRetainedUserAuditMcpCall */
      INSERT INTO mcp_call_audit_events
        (audience, correlation_id, actor_user_id, oauth_client_id, resource, jsonrpc_method, outcome)
      SELECT 'user', $1::uuid, $2::uuid, id, 'https://example.test/mcp', 'tools/list', 'accepted'
      FROM oauth_clients WHERE client_identifier = $3`,
      [randomUUID(), actorId, client.client_id],
    )
  } else {
    const { rows: owners } = await query<{ created_by_id: string | null }>(
      `/* readTestOAuthAuditGrantOwner */
      SELECT created_by_id FROM posts WHERE id = $1::uuid`,
      [postId],
    )
    const grantOwnerId = owners[0]?.created_by_id
    if (!grantOwnerId) throw new Error('Retained OAuth audit fixture needs a post owner')
    const grantId = uuidv7()
    await query(
      `/* insertTestOAuthAuditGrantAnchor */
      INSERT INTO oauth_grant_retention_anchors (id, user_id) VALUES ($1::uuid, $2::uuid)`,
      [grantId, grantOwnerId],
    )
    await query(
      `/* insertTestRetainedUserAuditOAuthServerEvent */
      INSERT INTO oauth_authorization_server_events
        (event_type, access_token_id, user_id, client_id, grant_id, resource, scopes)
      VALUES ('access_token_revoked', $1, $2, $3, $4, 'https://example.test/mcp', ARRAY['mcp.user:read']::api_scopes[])`,
      [randomUUID(), actorId, randomUUID(), grantId],
    )
  }
}

export async function countTestRetainedUserAuditRows(
  query: QueryExecutor,
  table: RetainedUserAuditTable,
  actorId: string,
): Promise<number> {
  const { rows } = await query<{ count: string }>(
    table === 'post_clearance_changes'
      ? `/* countTestRetainedUserAuditRows */ SELECT COUNT(*)::text AS count FROM post_clearance_changes WHERE changed_by_id = $1`
      : table === 'post_moderation_dispositions'
        ? `/* countTestRetainedUserAuditRows */ SELECT COUNT(*)::text AS count FROM post_moderation_dispositions WHERE actor_user_id = $1`
        : table === 'oauth_authorization_server_events'
          ? `/* countTestRetainedUserAuditRows */ SELECT COUNT(*)::text AS count FROM oauth_authorization_server_events WHERE user_id = $1`
          : `/* countTestRetainedUserAuditRows */ SELECT COUNT(*)::text AS count FROM mcp_call_audit_events WHERE actor_user_id = $1`,
    [actorId],
  )
  return Number(rows[0]!.count)
}
