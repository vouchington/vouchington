// By 5 seconds the caller has usually given up, so a slow query should fail and free its pooled
// connection. Worker jobs, migrations and the schema reset keep their own, longer limits.
const API_STATEMENT_TIMEOUT_MS = '5000'

/**
 * Sets the API server's statement timeout, replacing any value set outside the app. Call it before
 * `@data-stores/psql` loads: the pools read their configuration when they are created.
 */
export function applyApiStatementTimeout(): void {
  process.env.PG_STATEMENT_TIMEOUT_MS = API_STATEMENT_TIMEOUT_MS
}
