import type { QueryOptions } from '@data-stores/psql/types'
import { read, write } from '@data-stores/psql'
import type { OAuthGrantView, OAuthManagementPage } from './management-types.mts'
import { getOAuthClientDisplayName } from './known-clients.mts'

type OAuthGrantRow = OAuthGrantView & { client_metadata_url: string | null }

/**
 * Lists the apps a user has authorized. Consent does not count as use. Code and refresh exchange
 * touch the grant timestamp, while bearer use only touches the access token, so `last_used_at`
 * reports the latest real use signal.
 */
export async function listUserOAuthGrants(
  currentUserId: string,
  options: QueryOptions & { limit: number; afterId?: string },
): Promise<OAuthManagementPage<OAuthGrantView>> {
  const { afterId } = options
  // A separate cursor predicate lets generic plans seek. NULLS LAST matches the active owner index.
  const { rows } = await read<OAuthGrantRow>(
    `/* listUserOAuthGrants */ SELECT
       oauth_grant.id,
       oauth_grant.session_id,
       oauth_grant.attestation_status,
       json_build_object(
         'id', client.id,
         'client_id', client.client_identifier,
         'client_name', client.client_name,
         'verified', client.verified_at IS NOT NULL
       ) AS client,
       client.metadata_url AS client_metadata_url,
       oauth_grant.resource,
       oauth_grant.scopes::text[] AS scopes,
       oauth_grant.consented_at,
       CASE
         WHEN oauth_grant.last_used_at IS NULL THEN token_use.last_used_at
         WHEN token_use.last_used_at IS NULL THEN oauth_grant.last_used_at
         ELSE GREATEST(oauth_grant.last_used_at, token_use.last_used_at)
       END AS last_used_at
     FROM oauth_grants AS oauth_grant
     JOIN oauth_clients AS client
       ON client.id = oauth_grant.client_id
      AND client.revoked_at IS NULL
     LEFT JOIN LATERAL (
       SELECT access.last_used_at
       FROM oauth_access_tokens AS access
       WHERE access.grant_id = oauth_grant.id
         AND access.last_used_at IS NOT NULL
       ORDER BY access.last_used_at DESC NULLS LAST
       LIMIT 1
     ) AS token_use ON TRUE
     WHERE oauth_grant.user_id = $1
       AND oauth_grant.revoked_at IS NULL
       ${afterId == null ? '' : 'AND oauth_grant.id < $3'}
     ORDER BY oauth_grant.id DESC NULLS LAST
     LIMIT $2`,
    afterId == null
      ? [currentUserId, options.limit + 1]
      : [currentUserId, options.limit + 1, afterId],
    options,
  )
  const results = rows
    .slice(0, options.limit)
    .map(({ client_metadata_url: metadataUrl, ...grant }) =>
      metadataUrl
        ? {
            ...grant,
            client: { ...grant.client, client_name: getOAuthClientDisplayName(metadataUrl) },
          }
        : grant,
    )
  return { results, hasNextPage: rows.length > options.limit }
}

/**
 * Revokes one of the user's grants. The bearer, refresh and code paths all require an unrevoked
 * grant, so its outstanding credentials stop working on their next use, and consenting again
 * creates a new grant.
 */
export async function revokeUserOAuthGrant(
  currentUserId: string,
  grantId: string,
): Promise<boolean> {
  const result = await write(
    `/* revokeUserOAuthGrant */ UPDATE oauth_grants
     SET revoked_at = CURRENT_TIMESTAMP
     WHERE id = $1
       AND user_id = $2
       AND revoked_at IS NULL`,
    [grantId, currentUserId],
  )
  return result.rowCount === 1
}
