import { onTestFinished } from 'vitest'
import { beginTransaction } from '@data-stores/psql'
import { lockDelegatedPostThread } from '../services/posts/delegated-write-locks.mts'

/** Keep delegated fences held while a separate connection performs ordinary FK-backed writes. */
export async function withHeldDelegatedThreadFenceForTest<Result>(
  postId: string,
  operation: () => Promise<Result>,
): Promise<Result> {
  await using query = await beginTransaction()
  await lockDelegatedPostThread(postId, { query })
  const pending = operation()
  void pending.catch(() => undefined)
  let cleanup: Promise<void> | undefined
  const releaseAndDrain = () => {
    cleanup ??= query.rollback().finally(async () => {
      await pending.catch(() => undefined)
    })
    return cleanup
  }
  onTestFinished(releaseAndDrain)
  try {
    return await pending
  } finally {
    await releaseAndDrain()
  }
}
