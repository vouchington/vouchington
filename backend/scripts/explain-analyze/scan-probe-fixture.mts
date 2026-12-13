import { randomUUID } from 'node:crypto'
import { beginTransaction, Pool, type TransactionQuery, write } from '@data-stores/psql'
import { resolveDatabaseConnectionString } from '@data-stores/psql/connection-string-env'
import { isLocalPostgresUrl } from '../local-database-url.mts'

export async function withScanProbeUsers<T>(
  capture: (transaction: TransactionQuery, id: string) => Promise<T>,
): Promise<T> {
  const url = new URL(resolveDatabaseConnectionString())
  if (!isLocalPostgresUrl(url)) throw new Error('Scan probes require local PostgreSQL')
  const database = `voucha_tmp_scan_${randomUUID().replaceAll('-', '')}`
  url.pathname = `/${database}`
  await using cleanup = new AsyncDisposableStack()
  await write(`/* createScanProbeDatabase */ CREATE DATABASE "${database}" TEMPLATE template0`)
  cleanup.defer(async () => {
    await write(`/* dropScanProbeDatabase */ DROP DATABASE "${database}"`)
  })
  const pool = new Pool({ connectionString: url.href, max: 1 })
  cleanup.defer(() => pool.end())
  await using transaction = await beginTransaction({ client: pool })
  await transaction(`/* createScanProbeUsers */
    CREATE TABLE users (id uuid PRIMARY KEY, markdown text NOT NULL)`)
  // Spread a full ANALYZE sample over enough heap pages to favor a single primary-key lookup.
  const { rows } = await transaction<{ id: string }>(`/* seedScanProbeUsers */
    INSERT INTO users (id, markdown)
    SELECT uuidv7(), repeat('x', 1500) FROM generate_series(1, 100)
    RETURNING id`)
  await transaction('/* analyzeScanProbeUsers */ ANALYZE users')
  return await capture(transaction, rows[0]!.id)
}
