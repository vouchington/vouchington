import { getSiteUrl } from '@modules/utils'
import type { OAuthClientMetadataInput } from '@atproto/oauth-client-node'
import { BLUESKY_JWT_ALGORITHM, getBlueskyKeyset } from './keyset.mts'

// Identity only: 'atproto' proves which account signed in and grants no access to it.
const BLUESKY_OAUTH_SCOPE = 'atproto'

export function getBlueskyClientId(): string {
  return getSiteUrl('/client-metadata.json')
}

export function getBlueskyRedirectUri(): string {
  return getSiteUrl('/api/v1/auth/bluesky/callback')
}

// The client metadata document this app both self-hosts (at GET /client-metadata.json, so the
// authorization server can fetch and validate it by client_id) and passes to NodeOAuthClient's
// constructor — both call sites import this same function (and the same getBlueskyKeyset()
// promise-memoized singleton) so the document served and the document the SDK validates itself
// against can never drift apart.
//
// token_endpoint_auth_method is 'private_key_jwt' (a confidential client), not 'none', so nobody but
// this app can exchange an authorization code issued to its client_id. See keyset.mts for the ES256
// signing key. The public half is embedded inline as `jwks` rather than served from a separate
// `jwks_uri` route.
export async function getBlueskyClientMetadata(): Promise<OAuthClientMetadataInput> {
  const keyset = await getBlueskyKeyset()
  return {
    client_id: getBlueskyClientId(),
    client_name: 'Vouchington',
    client_uri: getSiteUrl('/'),
    redirect_uris: [getBlueskyRedirectUri()],
    scope: BLUESKY_OAUTH_SCOPE,
    grant_types: ['authorization_code'],
    response_types: ['code'],
    application_type: 'web',
    token_endpoint_auth_method: 'private_key_jwt',
    token_endpoint_auth_signing_alg: BLUESKY_JWT_ALGORITHM,
    jwks: keyset.toJSON(),
    dpop_bound_access_tokens: true,
  }
}
