import type { Pool, PoolClient } from 'pg'

export function checkoutPoolClient(pool: Pool): Promise<PoolClient> {
  return pool.connect()
}
