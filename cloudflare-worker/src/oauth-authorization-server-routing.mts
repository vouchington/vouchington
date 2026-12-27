const OAUTH_AUTHORIZATION_SERVER_ROUTE_RE = /^\/(?:authorize|register|revoke|token)\/?$/i

export const isOAuthAuthorizationServerRoute = (pathname: string): boolean =>
  OAUTH_AUTHORIZATION_SERVER_ROUTE_RE.test(pathname)

export const isOAuthClientAuthenticatedRoute = (pathname: string): boolean =>
  pathname === '/token' || pathname === '/revoke'
