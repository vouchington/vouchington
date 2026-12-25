import { write } from '@data-stores/psql'
import type { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { registerOAuthClient } from '../../../services/oauth-authorization-server/index.mts'
import {
  TEST_OAUTH_RESOURCE,
  TEST_OAUTH_SCOPE,
  randomTestOAuthRedirectUri,
} from './test-support.mts'

type TestUser = Pick<Awaited<ReturnType<typeof createTestUserDirect>>, 'id'>

// Registers a test OAuth client with the given name and binds a session-scoped MCP grant to it,
// for UI tests that need a controlled client_name instead of the fixed native app names.
export async function insertTestSessionMcpGrant(
  user: TestUser,
  session: { id: string },
  clientName: string,
): Promise<{ clientId: string; grantId: string }> {
  const registered = await registerOAuthClient({
    client_name: clientName,
    redirect_uris: [randomTestOAuthRedirectUri()],
    scope: TEST_OAUTH_SCOPE,
    token_endpoint_auth_method: 'none',
  })
  const { rows } = await write<{ id: string }>(
    `/* insertTestSessionMcpGrant */ INSERT INTO oauth_grants (
       user_id, client_id, session_id, attestation_status, resource, scopes, last_used_at
     )
     SELECT $1, client.id, $2, 'unattested'::oauth_native_attestation_statuses,
            $3, ARRAY['mcp.user:read', 'mcp.user:write']::api_scopes[], CURRENT_TIMESTAMP
     FROM oauth_clients AS client
     WHERE client.client_identifier = $4
     RETURNING id`,
    [user.id, session.id, TEST_OAUTH_RESOURCE, registered.client_id],
  )
  const grantId = rows[0]?.id
  if (!grantId) throw new Error('Failed to insert test session MCP grant')
  return { clientId: registered.client_id, grantId }
}
