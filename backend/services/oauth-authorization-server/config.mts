import { DynamicConfig } from '@data-stores/valkey'

export const OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_DEFAULT_SECONDS = 3600
export const OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_MAX_SECONDS = 86_400

export const oauthAuthorizationServerConfig = new DynamicConfig({
  key: 'oauth-authorization-server-config',
  fieldTypes: { access_token_last_used_write_interval_seconds: 'number' },
  defaultFields: {
    access_token_last_used_write_interval_seconds:
      OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_DEFAULT_SECONDS,
  },
})

/** Minimum seconds before bearer token validation writes `oauth_access_tokens.last_used_at` again. Zero disables throttling. */
export function getOAuthAccessTokenLastUsedWriteIntervalSeconds(): number {
  const value: unknown = oauthAuthorizationServerConfig.fields.get(
    'access_token_last_used_write_interval_seconds',
  )
  if (value === undefined) return OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_DEFAULT_SECONDS
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_DEFAULT_SECONDS
  }
  return value >= 0 && value <= OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_MAX_SECONDS
    ? value
    : OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_DEFAULT_SECONDS
}
