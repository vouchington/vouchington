import { vi } from 'vitest'
import { createPostgresLockObservers } from 'vouchington-tooling/postgres-test-faults'
import * as setup from '../data-stores/psql/setup.mts'
import { leaseDataRequestUpload } from '../services/account-data-requests/upload-lease.mts'
import {
  beforePartitionStatement,
  type createOperatorPartitionRaceSchema,
} from './operator-partition-creation-race.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'
import type { QueryExecutor } from '@data-stores/psql'

const { waitForTestPostgresLockWaiter } = createPostgresLockObservers({
  write: ({ text, values }) => setup.write(text, values),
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
