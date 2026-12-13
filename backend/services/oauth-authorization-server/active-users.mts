import type { TransactionQuery } from '@data-stores/psql'
import { hashToken } from '@modules/token-secrets'
import { OAUTH_SECRET_PURPOSES } from './constants.mts'

/** Read participant authority without fencing the user lifecycle. */
export async function readActiveOAuthParticipantUsers(
  userIds: readonly (string | null)[],
  query: TransactionQuery,
): Promise<Set<string>> {
  const participantIds = [...new Set(userIds.filter((userId): userId is string => userId !== null))]
  participantIds.sort()
  if (participantIds.length === 0) return new Set()
  const result = await query<{ id: string }>(
    `/* readActiveOAuthParticipantUsers */ SELECT id
     FROM users
     WHERE id = ANY($1::uuid[])
       AND deleted_at IS NULL`,
    [participantIds],
  )
  return new Set(result.rows.map(row => row.id))
}

export async function readOAuthAuthorizationCodeParticipantUserIds(
  rawCode: string,
  inputClientId: string,
  query: TransactionQuery,
): Promise<(string | null)[]> {
  const result = await query<{
    grant_user_id: string
    artifact_owner_user_id: string | null
    input_owner_user_id: string | null
  }>(
    `/* exchangeOAuthAuthorizationCode participants */ SELECT oauth_grant.user_id AS grant_user_id,
       artifact_client.owner_user_id AS artifact_owner_user_id,
       input_client.owner_user_id AS input_owner_user_id
     FROM oauth_authorization_codes AS code
     JOIN oauth_grants AS oauth_grant ON oauth_grant.id = code.grant_id
     JOIN oauth_clients AS artifact_client ON artifact_client.id = oauth_grant.client_id
     LEFT JOIN oauth_clients AS input_client ON input_client.client_identifier = $2
     WHERE code.code_hash = $1`,
    [hashToken(OAUTH_SECRET_PURPOSES.authorizationCode, rawCode), inputClientId],
  )
  const row = result.rows[0]
  if (row) return [row.grant_user_id, row.artifact_owner_user_id, row.input_owner_user_id]
  return readOAuthClientOwnerParticipant(inputClientId, query)
}

async function readOAuthClientOwnerParticipant(
  clientId: string,
  query: TransactionQuery,
): Promise<(string | null)[]> {
  const client = await query<{ owner_user_id: string | null }>(
    `/* OAuth client participant */ SELECT owner_user_id FROM oauth_clients WHERE client_identifier = $1`,
    [clientId],
  )
  return [client.rows[0]?.owner_user_id ?? null]
}
