import { advisoryLockPool, beginTransaction } from '@data-stores/psql'
import { vi } from 'vitest'
import { assertTestOwnedPostgresWait } from 'vouchington-tooling/postgres-test-faults'
import { createOutboundCopyrightCorrespondence } from '../services/copyright-notices/correspondence.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

export async function writeThreadRaceCorrespondence(
  input: Parameters<typeof createOutboundCopyrightCorrespondence>[0],
  holderProcessId: number,
  releaseHolder: () => void,
) {
  const observer = await advisoryLockPool.connect()
  try {
    await using transaction = await beginTransaction()
    const writerProcessId = await getTestPostgresBackendProcessId(transaction)
    const writer = createOutboundCopyrightCorrespondence(input, transaction)
    const settled = Promise.allSettled([writer])
    try {
      // Read the owned lock queue directly. Waiting for a log notice holds the
      // SERIALIZABLE page open until PostgreSQL's deadlock timer expires.
      await vi.waitFor(
        () =>
          assertTestOwnedPostgresWait(
            observer,
            writerProcessId,
            holderProcessId,
            '/* lockCopyrightActionGenerationsForWrite */',
          ),
        { interval: 5, timeout: 1_000 },
      )
      releaseHolder()
      const message = await writer
      await transaction.commit()
      return message
    } finally {
      releaseHolder()
      await settled
    }
  } finally {
    observer.release()
  }
}
