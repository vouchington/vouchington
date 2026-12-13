import { applyAllMigrations } from '@data-stores/psql/migrate'
import type { PoolClient } from '@data-stores/psql/types'

class NoActiveTransaction extends Error {
  readonly code = '25P01'
}

export async function bootstrapViewTransactions(session: PoolClient) {
  const committed: string[][] = []
  let current: string[] | undefined
  const emptyResult = { command: '', fields: [], oid: 0, rowCount: 0, rows: [] }
  const client = Object.assign(session, {
    async query(input: string | { text: string }) {
      const sql = typeof input === 'string' ? input : input.text
      // An idle PostgreSQL session rejects savepoints outside a transaction.
      if (!current && sql.startsWith('SAVEPOINT ')) throw new NoActiveTransaction('No transaction')
      if (sql.endsWith(' BEGIN')) current = []
      if (sql.endsWith(' COMMIT') && current) committed.push(current)
      if (sql.endsWith(' COMMIT') || sql.endsWith(' ROLLBACK')) current = undefined
      const view = /CREATE OR REPLACE VIEW (\w+)/.exec(sql)
      if (view) current?.push(view[1])
      return emptyResult
    },
  })

  await applyAllMigrations(undefined, {
    forced: true,
    logger: { log() {}, error() {} },
    platform: {
      withMigrationSession: handler => handler(client),
      async runMigrations() {},
      async write() {
        return emptyResult
      },
    },
  })
  return committed
}
