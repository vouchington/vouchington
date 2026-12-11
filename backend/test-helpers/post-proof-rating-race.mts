import { beginTransaction } from '@data-stores/psql'
import type { PrivateUser } from '../services/users/types.mts'
import { uploadPostProofInTransaction } from '../services/posts/proof-upload.mts'
import { withTestOwnedPostgresWait } from './postgres-client-lock-observer.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

export async function withConcurrentProofUploadForTest<T>(
  user: PrivateUser,
  postId: string,
  operation: () => Promise<T>,
): Promise<T> {
  await using holder = await beginTransaction()
  await uploadPostProofInTransaction(
    holder,
    user,
    postId,
    Buffer.from('%PDF-1.7\nproof').toString('base64'),
  )
  const holderProcessId = await getTestPostgresBackendProcessId(holder)
  return await withTestOwnedPostgresWait(
    {
      holderProcessId,
      pool: 'write',
      lock: { kind: 'transaction' },
      queryMarker: 'lockDelegatedPostThread.rows',
      releaseHolder: () => holder[Symbol.asyncDispose](),
    },
    async waitForLock => {
      const pending = operation()
      await waitForLock(pending)
      await holder.commit()
      return pending
    },
  )
}
