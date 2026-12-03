import { vi } from 'vitest'
import { createPostgresLockObservers } from 'vouchington-tooling/postgres-test-faults'
import * as setup from '../data-stores/psql/setup.mts'
import { leaseDataRequestUpload } from '../services/account-data-requests/update.mts'
import {
  beforePartitionStatement,
  type createOperatorPartitionRaceSchema,
} from './operator-partition-creation-race.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'
import { writePartitionRaceExportAttempt } from './operator-partition-creation-fixtures.mts'
import { rejectQuery, TestPostgresDeadlock } from './injected-failures.mts'
import type { OwnedTransaction, QueryExecutor } from '@data-stores/psql'

const realWrite = setup.write
const { waitForTestPostgresLockWaiter } = createPostgresLockObservers({
  write: ({ text, values }) => realWrite(text, values),
  timeoutMs: 1_000,
})

export async function runExportPartitionLeaseOverlap(
  begin: Awaited<ReturnType<typeof createOperatorPartitionRaceSchema>>,
  requestId: string,
  operation: 'split' | 'retire',
  runOperator: (query: QueryExecutor) => Promise<void>,
) {
  const leaseReady = Promise.withResolvers<void>()
  const resumeLease = Promise.withResolvers<void>()
  let attempts = 0
  const beginSpy = vi.spyOn(setup, 'beginTransaction').mockImplementation(async () => {
    const transaction = await begin()
    attempts += 1
    await transaction.client.query("SET LOCAL deadlock_timeout = '200ms'")
    if (attempts > 1) return transaction
    return new Proxy(transaction, {
      async apply(target, thisArgument, argumentsList) {
        const [input] = argumentsList
        if (typeof input !== 'string' && input.text.includes('/* leaseDataRequestUpload */')) {
          leaseReady.resolve()
          await resumeLease.promise
        }
        return Reflect.apply(target, thisArgument, argumentsList)
      },
    })
  })

  let lease: Promise<Date | null> | undefined
  async function startLease() {
    lease = leaseDataRequestUpload(requestId, requestId)
    await Promise.race([
      leaseReady.promise,
      lease.then(() => {
        throw new Error('Upload lease finished before reaching its update')
      }),
    ])
  }

  try {
    {
      await using operator = await begin()
      await operator.client.query("SET LOCAL deadlock_timeout = '1s'")
      const operatorPid = await getTestPostgresBackendProcessId(operator)
      if (operation === 'retire') await startLease()
      const marker =
        operation === 'split'
          ? 'createUserDataRequestRange:attachAttempts'
          : 'retireUserDataRequestRange:dropAttempts'
      await runOperator(
        beforePartitionStatement(operator, marker, async () => {
          if (operation === 'split') await startLease()
          resumeLease.resolve()
          // Start the conflicting DDL only after the first lease is waiting on the operator.
          await waitForTestPostgresLockWaiter(operatorPid, '/* leaseDataRequestUpload */')
        }),
      )
      await operator.commit()
    }
    return { lease: await lease, attempts }
  } finally {
    resumeLease.resolve()
    await lease?.catch(() => undefined)
    beginSpy.mockRestore()
  }
}

export async function runExportPartitionOverlap<Result>(
  begin: () => Promise<OwnedTransaction>,
  marker: string,
  queryMarker: string,
  runOperator: (query: QueryExecutor) => Promise<void>,
  runWriter: () => Promise<Result>,
): Promise<Result> {
  async function beginWriter() {
    const transaction = await begin()
    await transaction.client.query("SET LOCAL deadlock_timeout = '200ms'")
    return transaction
  }
  const beginSpy = vi.spyOn(setup, 'beginTransaction').mockImplementation(beginWriter)
  const scopedQuery = (async (input, values) => {
    await using transaction = await beginWriter()
    const result = await transaction(input, Array.isArray(values) ? values : undefined)
    await transaction.commit()
    return result
  }) as typeof setup.write
  const writeSpy = vi.spyOn(setup, 'write').mockImplementation(scopedQuery)
  const readSpy = vi.spyOn(setup, 'read').mockImplementation(scopedQuery)
  const writer = Promise.withResolvers<Result>()
  void writer.promise.catch(() => undefined)
  let started = false
  try {
    {
      await using operator = await begin()
      await operator.client.query("SET LOCAL deadlock_timeout = '1s'")
      const operatorPid = await getTestPostgresBackendProcessId(operator)
      await runOperator(
        beforePartitionStatement(operator, marker, async () => {
          started = true
          writer.resolve(runWriter())
          await waitForTestPostgresLockWaiter(operatorPid, queryMarker)
        }),
      )
      await operator.commit()
    }
    if (!started) throw new Error(`Export partition operation did not reach ${marker}`)
    return await writer.promise
  } finally {
    if (started) await writer.promise.catch(() => undefined)
    readSpy.mockRestore()
    writeSpy.mockRestore()
    beginSpy.mockRestore()
  }
}

export async function runExportLeaseAfterTwoDeadlocks(
  begin: () => Promise<OwnedTransaction>,
  requestId: string,
) {
  let attempts = 0
  const deadlock = new TestPostgresDeadlock('Injected PostgreSQL deadlock')
  const beginSpy = vi.spyOn(setup, 'beginTransaction').mockImplementation(async () => {
    const transaction = await begin()
    attempts += 1
    return attempts <= 2
      ? rejectQuery(
          transaction,
          statement => statement.includes('/* leaseDataRequestUpload */'),
          deadlock,
        )
      : transaction
  })
  try {
    return { lease: await leaseDataRequestUpload(requestId, requestId), attempts }
  } finally {
    beginSpy.mockRestore()
  }
}

export async function withExportPartitionRaceTransactions<Result>(
  begin: () => Promise<OwnedTransaction>,
  run: () => Promise<Result>,
) {
  const beginSpy = vi.spyOn(setup, 'beginTransaction').mockImplementation(begin)
  try {
    return await run()
  } finally {
    beginSpy.mockRestore()
  }
}

export async function failPartitionRaceExport(query: OwnedTransaction, requestId: string) {
  await writePartitionRaceExportAttempt(query, requestId)
  await query(
    `/* testPartitionRace:failExport */ UPDATE user_data_requests
      SET failed_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [requestId],
  )
}

export async function seedReadyPartitionRaceExport(
  query: OwnedTransaction,
  requestId: string,
  objectKey = 'partition-race.zip',
) {
  await query(
    `/* testPartitionRace:readyExport */ UPDATE user_data_requests
      SET completed_at = CURRENT_TIMESTAMP, processing_started_at = CURRENT_TIMESTAMP,
          expires_at = CURRENT_TIMESTAMP + INTERVAL '1 day', s3_key = $2
      WHERE id = $1`,
    [requestId, objectKey],
  )
}
