import { onTestFinished } from 'vitest'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'
import {
  beginTransaction,
  type TransactionQuery,
  advisoryLockPool,
  jobSerializationPool,
  readPool,
  writePool,
} from '@data-stores/psql'
import {
  withTestOwnedPostgresWait as withPoolsOwnedPostgresWait,
  type TestOwnedPostgresWaitOptions as PoolsOwnedPostgresWaitOptions,
} from '@vouchington/postgres/testing'
import { getOptionalRequestClientInfo } from '../modules/request-client-info/index.mts'
import { testLockNoticeOptions } from './postgres-lock-notice-options.mts'

export type TestOwnedPostgresWaitOptions = Omit<
  PoolsOwnedPostgresWaitOptions,
  'pool' | 'observerPool' | 'notice' | 'isOwnedRequest'
> & { pool: 'advisory' | 'read' | 'write' | 'job-serialization' }

/** Bind an owned wait to Vouchington's named pools, with an observer on a different pool. */
export function bindTestOwnedPostgresWait(
  options: TestOwnedPostgresWaitOptions,
): PoolsOwnedPostgresWaitOptions {
  const pool =
    options.pool === 'write'
      ? writePool
      : options.pool === 'read'
        ? readPool
        : options.pool === 'job-serialization'
          ? jobSerializationPool
          : advisoryLockPool
  return {
    ...options,
    pool,
    observerPool: options.pool === 'write' ? advisoryLockPool : writePool,
    isOwnedRequest: requestId => getOptionalRequestClientInfo()?.requestId === requestId,
    notice: testLockNoticeOptions,
  }
}

/** Observe every Promise checkout in this action or actual HTTP request until the target wait. */
export function withTestOwnedPostgresWait<Result>(
  options: TestOwnedPostgresWaitOptions,
  action: (waitForLock: (operation: Promise<unknown>) => Promise<void>) => Promise<Result>,
): Promise<Result> {
  return withPoolsOwnedPostgresWait(
    { ...bindTestOwnedPostgresWait(options), registerCleanup: onTestFinished },
    action,
  )
}

/** Commit the competing write only after the cleanup has selected its old row version. */
export async function runCleanupBehindTestWrite<Result>(
  queryMarker: string,
  writeRow: (query: TransactionQuery) => Promise<void>,
  cleanup: () => Promise<Result>,
): Promise<Result> {
  await using holder = await beginTransaction()
  await writeRow(holder)
  return await withTestOwnedPostgresWait(
    {
      pool: 'write',
      holderProcessId: await getTestPostgresBackendProcessId(holder),
      lock: { kind: 'transaction' },
      queryMarker,
      releaseHolder: () => holder[Symbol.asyncDispose](),
    },
    async waitForLock => {
      const pending = cleanup()
      await waitForLock(pending)
      await holder.commit()
      return pending
    },
  )
}
