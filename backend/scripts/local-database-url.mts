const LOCAL_DATABASE_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const LIBPQ_CONNECTION_OVERRIDE_PARAMS = ['host', 'hostaddr', 'service', 'dbname', 'port']

/**
 * True when a PostgreSQL URL targets only loopback: a postgres scheme, a loopback host, and no
 * libpq query parameter that could redirect the connection elsewhere.
 */
export function isLocalPostgresUrl(url: URL): boolean {
  return (
    (url.protocol === 'postgres:' || url.protocol === 'postgresql:') &&
    LOCAL_DATABASE_HOSTS.has(url.hostname) &&
    !LIBPQ_CONNECTION_OVERRIDE_PARAMS.some(param => url.searchParams.has(param))
  )
}
