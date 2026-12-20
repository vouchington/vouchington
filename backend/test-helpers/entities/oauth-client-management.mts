import { caches } from '../../services/entity-cache/caches.mts'
import { beginTransaction, read, write, type TransactionQuery } from '@data-stores/psql'
import { getTestPostgresBackendProcessId } from '../postgres-lock-wait.mts'
import {
  duringTestOAuthClientUpdate,
  type OperationDuringClientUpdate,
} from '../oauth-client-snapshots.mts'

/** Returns the internal row id that management routes address a client by. */
export async function getTestOAuthClientRowId(clientId: string): Promise<string> {
  const { rows } = await read<{ id: string }>(
    `/* getTestOAuthClientRowId */ SELECT id FROM oauth_clients WHERE client_identifier = $1`,
    [clientId],
  )
  const row = rows[0]
  if (!row) throw new Error(`OAuth client ${clientId} does not exist`)
  return row.id
}

/** Returns the public OAuth client id that responses carry for a client's internal row id. */
export async function getTestOAuthClientPublicId(id: string): Promise<string> {
  const { rows } = await read<{ client_identifier: string }>(
    `/* getTestOAuthClientPublicId */ SELECT client_identifier FROM oauth_clients WHERE id = $1`,
    [id],
  )
  const row = rows[0]
  if (!row) throw new Error(`OAuth client row ${id} does not exist`)
  return row.client_identifier
}

/** Records staff verification directly, for tests that only need a verified client. */
export async function setTestOAuthClientVerified(
  id: string,
  verifiedById: string,
  options: { query?: TransactionQuery; verifiedAt?: Date } = {},
): Promise<void> {
  const query = options.query ?? write
  await query(
    `/* setTestOAuthClientVerified */ UPDATE oauth_clients
     SET verified_at = COALESCE($3::timestamptz, CURRENT_TIMESTAMP), verified_by_id = $2
     WHERE id = $1`,
    [id, verifiedById, options.verifiedAt ?? null],
  )
  if (!options.query) await caches.provenance_clients.delete(id)
}

/** Withdraws staff verification directly, as a staff action would. */
export async function clearTestOAuthClientVerified(id: string): Promise<void> {
  await write(
    `/* clearTestOAuthClientVerified */ UPDATE oauth_clients
     SET verified_at = NULL, verified_by_id = NULL
     WHERE id = $1`,
    [id],
  )
  await caches.provenance_clients.delete(id)
}

/** Renames a client directly, as a registration update would. */
export async function renameTestOAuthClient(id: string, clientName: string): Promise<void> {
  await write(
    `/* renameTestOAuthClient */ UPDATE oauth_clients SET client_name = $2 WHERE id = $1`,
    [id, clientName],
  )
  await caches.provenance_clients.delete(id)
}

/**
 * Gives an anonymously registered client an owner, as a signed-in registration would, and returns
 * the app id that the owner's management calls take.
 */
export async function assignTestOAuthClientOwner(
  clientId: string,
  ownerUserId: string,
): Promise<string> {
  const { rows } = await write<{ id: string }>(
    `/* assignTestOAuthClientOwner */ UPDATE oauth_clients
     SET owner_user_id = $2
     WHERE client_identifier = $1
     RETURNING id`,
    [clientId, ownerUserId],
  )
  const row = rows[0]
  if (!row) throw new Error(`OAuth client ${clientId} does not exist`)
  return row.id
}

/** Read committed redirect metadata while replacement remains uncommitted. */
export function replaceTestOAuthRedirectUrisDuringRead<T>(
  input: OperationDuringClientUpdate<T> & { redirectUris: string[] },
): Promise<T> {
  return duringTestOAuthClientUpdate(input, transaction =>
    transaction(
      `/* replaceTestOAuthRedirectUrisDuringRead */ UPDATE oauth_clients
       SET redirect_uris = $2::text[]
       WHERE client_identifier = $1`,
      [input.clientId, input.redirectUris],
    ),
  )
}

/** Replaces a client's secret hash; `start`'s operation must authenticate against the new hash. */
export function rotateTestOAuthClientSecretDuringRead<T>(
  input: OperationDuringClientUpdate<T> & { clientSecretHash: string },
): Promise<T> {
  return duringTestOAuthClientUpdate(input, transaction =>
    transaction(
      `/* rotateTestOAuthClientSecretDuringRead */ UPDATE oauth_clients
       SET client_secret_hash = $2
       WHERE client_identifier = $1`,
      [input.clientId, input.clientSecretHash],
    ),
  )
}

export async function revokeTestOAuthClient(id: string): Promise<void> {
  await write(
    `/* revokeTestOAuthClient */ UPDATE oauth_clients
     SET revoked_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [id],
  )
}

// Insert behind fresh verification fixtures from the outset, even with parallel workers.
export async function insertTestOAuthClientPage(ownerId: string): Promise<string[]> {
  const { rows } = await write<{ id: string }>(
    `/* insertTestOAuthClientPage */ INSERT INTO oauth_clients (
       id, owner_user_id, client_identifier, client_name, client_type, token_endpoint_auth_method,
       redirect_uris, grant_types, response_types, scopes
     )
     SELECT uuidv7(interval '-1 day'), $1, 'voucha_' || gen_random_uuid()::text,
            'Pagination app ' || n, 'public', 'none', ARRAY['https://agent.example/callback'],
            ARRAY['authorization_code', 'refresh_token']::oauth_grant_types[],
            ARRAY['code']::oauth_response_types[], ARRAY['mcp.user:read']::api_scopes[]
     FROM generate_series(1, 26) AS n
     RETURNING id`,
    [ownerId],
  )
  return rows.map(row => row.id)
}

export async function deleteTestOAuthClients(ids: string[]): Promise<void> {
  await write(`/* deleteTestOAuthClients */ DELETE FROM oauth_clients WHERE id = ANY($1::uuid[])`, [
    ids,
  ])
}

/** Hold an owned client update open while authority readers use committed metadata. */
export async function startPausedTestOAuthClientUpdate(
  clientId: string,
): Promise<{ completed: Promise<void>; holderProcessId: number; release(): void }> {
  const release = Promise.withResolvers<void>()
  const locked = Promise.withResolvers<number>()
  const completed = (async () => {
    await using transaction = await beginTransaction()
    await transaction(
      `/* startPausedTestOAuthClientUpdate */ UPDATE oauth_clients
       SET client_name = client_name WHERE client_identifier = $1`,
      [clientId],
    )
    locked.resolve(await getTestPostgresBackendProcessId(transaction))
    await release.promise
    await transaction.commit()
  })()
  void completed.catch(locked.reject)
  return {
    completed,
    holderProcessId: await locked.promise,
    release: () => release.resolve(),
  }
}

/** Marks a client as described by a client metadata document rather than registered via DCR. */
export async function setTestOAuthClientMetadataUrl(
  id: string,
  metadataUrl: string,
): Promise<void> {
  await write(
    `/* setTestOAuthClientMetadataUrl */ UPDATE oauth_clients
     SET client_identifier = $2,
         metadata_url = $2,
         metadata_refresh_generation = nextval('oauth_client_metadata_refresh_generation_seq'),
         metadata_refreshed_at = CURRENT_TIMESTAMP,
         metadata_expires_at = CURRENT_TIMESTAMP + INTERVAL '5 minutes',
         owner_user_id = NULL,
         client_type = 'public',
         token_endpoint_auth_method = 'none',
         client_secret_hash = NULL,
         verified_at = NULL,
         verified_by_id = NULL
     WHERE id = $1`,
    [id, metadataUrl],
  )
  await caches.provenance_clients.delete(id)
}
