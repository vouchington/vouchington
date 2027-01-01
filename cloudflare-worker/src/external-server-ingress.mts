const APPLE_APP_STORE_NOTIFICATION_PATH = '/api/v1/memberships/apple-app-store/notifications'
const GOOGLE_PLAY_NOTIFICATION_PATH = '/api/v1/memberships/google-play/notifications'
const OAUTH_SERVER_POST_PATHS = new Set(['/register', '/revoke', '/token'])
// Stateless Streamable HTTP MCP endpoints authenticate exclusively via Bearer credentials (never
// browser cookies); minting or forwarding dt/st cookies causes the backend origin guard to reject
// unauthenticated OAuth discovery POSTs as cookie-bearing cross-site mutations.
const MCP_POST_INGRESS_PATHS = [
  '/api/v1/mcp',
  '/api/v1/admin/mcp',
  '/api/v1/community-moderation/mcp',
  '/api/v1/brand/mcp',
  '/api/v1/legal/mcp',
] as const
const MCP_POST_INGRESS_PATH_SET: ReadonlySet<string> = new Set(MCP_POST_INGRESS_PATHS)
const FEDERATION_GET_INGRESS_PATHS = new Set([
  '/.well-known/webfinger',
  '/.well-known/nodeinfo',
  '/nodeinfo/2.0',
  '/client-metadata.json',
])
// RFC 8414 and RFC 9728 discovery documents that MCP and OAuth clients fetch before any session exists.
const OAUTH_DISCOVERY_GET_INGRESS_PATHS: ReadonlySet<string> = new Set([
  '/.well-known/oauth-authorization-server',
  ...MCP_POST_INGRESS_PATHS.map(path => `/.well-known/oauth-protected-resource${path}`),
])
const ACTIVITYPUB_ACTOR_PATH_RE =
  /^\/ap\/users\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const WEBSUB_CALLBACK_PATH_RE =
  /^\/api\/v1\/websub\/subscriptions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Hub callbacks and federation deliveries. One sender reaches us from few addresses for many
 * accounts or feeds, so the origin limits them by its own rules instead of the edge buckets. The
 * match is exact: a trailing slash or other case stays limited at the edge.
 */
export const isOriginRateLimitedIngress = (method: string, pathname: string): boolean =>
  (method === 'POST' && pathname === '/ap/inbox') ||
  ((method === 'GET' || method === 'POST') && WEBSUB_CALLBACK_PATH_RE.test(pathname))

const normalizeIngressPathname = (pathname: string): string => {
  const withoutTrailingSlash =
    pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  return withoutTrailingSlash.toLowerCase()
}

/**
 * Requests from external servers do not carry a browser session. Keeping their method/path
 * classification centralized prevents a new ingress from accidentally minting or forwarding dt/st
 * cookies, while each origin remains responsible for authenticating its own sender.
 */
export const isExternalServerToServerIngress = (method: string, pathname: string): boolean => {
  const normalizedPathname = normalizeIngressPathname(pathname)
  const normalizedMethod = method.toUpperCase()
  if (
    normalizedMethod === 'POST' &&
    (normalizedPathname === APPLE_APP_STORE_NOTIFICATION_PATH ||
      normalizedPathname === GOOGLE_PLAY_NOTIFICATION_PATH ||
      OAUTH_SERVER_POST_PATHS.has(normalizedPathname) ||
      MCP_POST_INGRESS_PATH_SET.has(normalizedPathname))
  ) {
    return true
  }

  if (normalizedMethod === 'GET') {
    return (
      WEBSUB_CALLBACK_PATH_RE.test(normalizedPathname) ||
      FEDERATION_GET_INGRESS_PATHS.has(normalizedPathname) ||
      OAUTH_DISCOVERY_GET_INGRESS_PATHS.has(normalizedPathname) ||
      ACTIVITYPUB_ACTOR_PATH_RE.test(normalizedPathname)
    )
  }

  return (
    normalizedMethod === 'POST' &&
    (normalizedPathname === '/ap/inbox' || WEBSUB_CALLBACK_PATH_RE.test(normalizedPathname))
  )
}
