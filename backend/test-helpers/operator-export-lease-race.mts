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
const leaseRetryDeadlineMs = 1_500
const { waitForTestPostgresLockWaiter } = createPostgresLockObservers({
  write: ({ text, values }) => realWrite(text, values),
  timeoutMs: 1_000,
})

async function waitForLeaseRetry(retrying: Promise<void>, lease: Promise<Date | null>) {
  const deadline = AbortSignal.timeout(leaseRetryDeadlineMs)
  const expired = Promise.withResolvers<never>()
  const onTimeout = () => expired.reject(new Error('Export upload lease did not start its retry'))
  deadline.addEventListener('abort', onTimeout, { once: true })
  try {
    await Promise.race([
      retrying,
      expired.promise,
      lease.then(() => {
        throw new Error('Upload lease finished before retrying the overlapped transaction')
      }),
    ])
  } finally {
    deadline.removeEventListener('abort', onTimeout)
  }
}

export async function runExportPartitionLeaseOverlap(
  begin: Awaited<ReturnType<typeof createOperatorPartitionRaceSchema>>,
  requestId: string,
  operation: 'split' | 'retire',
  runOperator: (query: QueryExecutor) => Promise<void>,
) {
  const retryReady = Promise.withResolvers<void>()
  const resumeRetry = Promise.withResolvers<void>()
  const deadlock = new TestPostgresDeadlock('Injected PostgreSQL deadlock during partition DDL')
  let attempts = 0
  const beginSpy = vi.spyOn(setup, 'beginTransaction').mockImplementation(async () => {
    attempts += 1
    if (attempts > 1) {
      retryReady.resolve()
      await resumeRetry.promise
      return begin()
    }
    return rejectQuery(
      await begin(),
      statement => statement.includes('/* leaseDataRequestUpload */'),
      deadlock,
    )
  })

  let lease: Promise<Date | null> | undefined
  try {
    {
      await using operator = await begin()
      const marker =
        operation === 'split'
          ? 'createUserDataRequestRange:attachAttempts'
          : 'retireUserDataRequestRange:dropAttempts'
      await runOperator(
        beforePartitionStatement(operator, marker, async () => {
          const pendingLease = leaseDataRequestUpload(requestId, requestId)
          lease = pendingLease
          await waitForLeaseRetry(retryReady.promise, pendingLease)
        }),
      )
      await operator.commit()
    }
    resumeRetry.resolve()
    return { lease: await lease, attempts }
  } finally {
    resumeRetry.resolve()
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
    try {
      await transaction.client.query("SET LOCAL deadlock_timeout = '200ms'")
      return transaction
    } catch (err) {
      await transaction[Symbol.asyncDispose]()
      throw err
    }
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
