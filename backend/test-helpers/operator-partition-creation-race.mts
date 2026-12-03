import { randomUUID } from 'node:crypto'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { onTestFinished, vi } from 'vitest'
import * as setup from '../data-stores/psql/setup.mts'
import { updatePostTitleMarkdown } from './entities/posts.mts'

const beginBoundedTransaction = setup.beginBoundedTransaction
type TransactionBudget = Parameters<typeof beginBoundedTransaction>[0]

export async function createOperatorPartitionRaceSchema(includePublic = false) {
  const begin = beginTransaction
  const schema = `partition_race_${randomUUID().replaceAll('-', '')}`
  // no-mistakes-disable-next-line postgres-no-test-state-mutation -- Concurrent operator DDL needs a private namespace visible to both connections. This schema is unique to the test.
  await write(`/* testPartitionRace:createSchema */ CREATE SCHEMA ${schema}`)
  onTestFinished(async () => {
    // no-mistakes-disable-next-line postgres-no-test-state-mutation -- Remove only this test's private namespace and its partition fixtures.
    await write(`/* testPartitionRace:dropSchema */ DROP SCHEMA ${schema} CASCADE`)
  })
  return async function beginScopedTransaction(budget?: TransactionBudget) {
    const transaction = budget ? await beginBoundedTransaction(budget) : await begin()
    try {
      await transaction(
        `/* testPartitionRace:searchPath */ SET LOCAL search_path TO ${schema}, pg_catalog${includePublic ? ', public' : ''}`,
      )
      return transaction
    } catch (err) {
      await transaction[Symbol.asyncDispose]()
      throw err
    }
  }
}

export async function withScopedPartitionOperator<Result>(
  begin: Awaited<ReturnType<typeof createOperatorPartitionRaceSchema>>,
  run: () => Promise<Result>,
): Promise<Result> {
  const spy = vi.spyOn(setup, 'beginBoundedTransaction').mockImplementation(begin)
  try {
    return await run()
  } finally {
    spy.mockRestore()
  }
}

/** Run a committed producer step between two real statements of the operator transaction. */
export function beforePartitionStatement(
  query: QueryExecutor,
  marker: string,
  writeConcurrently: () => Promise<void>,
): QueryExecutor {
  let pending = true
  return (async (statement: string, values?: readonly unknown[]) => {
    if (pending && statement.includes(marker)) {
      pending = false
      await writeConcurrently()
    }
    return query(statement, values)
  }) as QueryExecutor
}

export async function readAttachedDefaults(query: QueryExecutor, parents: readonly string[]) {
  const { rows } = await query<{ name: string }>(
    `/* testPartitionRace:attachedDefaults */ SELECT parent.relname AS name
    FROM pg_partitioned_table catalog
    JOIN pg_class parent ON parent.oid = catalog.partrelid
    JOIN pg_inherits link ON link.inhparent = parent.oid AND link.inhrelid = catalog.partdefid
    WHERE parent.relnamespace = current_schema()::regnamespace AND parent.relname = ANY($1)
    ORDER BY parent.relname`,
    [parents],
  )
  return rows.map(row => row.name)
}

export async function updatePostWhileCheckingClearancePartition(
  postId: string,
  checkPartition: () => Promise<void>,
): Promise<string | undefined> {
  const title = 'Post edited during clearance partition check'
  await using writer = await beginTransaction()
  await updatePostTitleMarkdown(postId, title, 'Concurrent post edit.', { query: writer })
  await checkPartition()
  await writer.commit()
  const { rows } = await write<{ title: string }>(sql`
    /* updatePostWhileCheckingClearancePartition */
    SELECT title FROM posts WHERE id = ${postId}
  `)
  return rows[0]?.title
}
