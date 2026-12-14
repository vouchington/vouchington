import {
  OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_MAX_SECONDS,
  oauthAuthorizationServerConfig,
} from '@services/oauth-authorization-server/config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const oauthAuthorizationServerRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'oauth-authorization-server-config',
  label: 'OAuth Authorization Server',
  description: 'Runtime write throttling for OAuth access token activity timestamps.',
  config: oauthAuthorizationServerConfig,
  access: { update_roles: ['developer'] },
  fields: {
    access_token_last_used_write_interval_seconds: {
      description:
        'Minimum seconds between last_used_at updates for a validated OAuth access token. Zero updates on every request.',
      integer: true,
      minValue: 0,
      maxValue: OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_MAX_SECONDS,
    },
  },
})
