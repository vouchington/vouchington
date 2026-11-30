import { randomUUID } from 'node:crypto'
import { psql, write, type TransactionQuery } from '@data-stores/psql'
import { vi } from 'vitest'
import { positionCopyrightOperationalCursor } from './copyright-operational-retention.mts'
import { withCommittedPostgresTransactionForTest } from './postgres-transaction.mts'

/**
 * Give this test's real sweeps a private copy of the cursor table. All case and intake data
 * still comes from the shared application tables, so use an owned UUID interval.
 * The transaction spies are scoped to one sequential test and preserve the caller's options.
 */
export async function createOwnedCopyrightOperationalCursor() {
  const schema = `test_copyright_cursor_${randomUUID().replaceAll('-', '')}`
  await withCommittedPostgresTransactionForTest(async query => {
    await query(`/* createOwnedCopyrightCursorSchema */ CREATE SCHEMA ${schema}`)
    await query(`/* createOwnedCopyrightCursorTable */
      CREATE TABLE ${schema}.copyright_notice_operational_retention_cursors
      (LIKE public.copyright_notice_operational_retention_cursors INCLUDING ALL)`)
  })

  async function useCursor<Options, Transaction extends TransactionQuery & AsyncDisposable>(
    begin: (options: Options) => Promise<Transaction>,
    options: Options,
  ): Promise<Transaction> {
    const transaction = await begin(options)
    try {
      await transaction(
        `/* useOwnedCopyrightCursorSchema */ SET LOCAL search_path TO ${schema}, public`,
      )
      return transaction
    } catch (err) {
      await transaction[Symbol.asyncDispose]()
      throw err
    }
  }

  const begin = psql.beginTransaction
  const beginBounded = psql.beginBoundedTransaction
  const transactionSpy = vi
    .spyOn(psql, 'beginTransaction')
    .mockImplementation(options => useCursor(begin, options))
  const boundedSpy = vi
    .spyOn(psql, 'beginBoundedTransaction')
    .mockImplementation(options => useCursor(beginBounded, options))
  return {
    query: withCommittedPostgresTransactionForTest,
    position(
      kind: Parameters<typeof positionCopyrightOperationalCursor>[0],
      firstId: string,
      lastId = firstId,
    ) {
      return withCommittedPostgresTransactionForTest(query =>
        positionCopyrightOperationalCursor(kind, firstId, lastId, query),
      )
    },
    async [Symbol.asyncDispose]() {
      boundedSpy.mockRestore()
      transactionSpy.mockRestore()
      await write(`/* dropOwnedCopyrightCursorSchema */ DROP SCHEMA ${schema} CASCADE`)
    },
  }
}
