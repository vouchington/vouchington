import { isLockNotAvailable } from '@vouchington/postgres'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import createError from 'http-errors'

export async function runPostProofTransaction(
  operation: (options: { query: TransactionQuery }) => Promise<void>,
): Promise<void> {
  try {
    // Proof requests share the post writer lock with edits and deletion. Let the caller retry.
    await using query = await beginTransaction()
    // ast-grep-ignore: no-three-sequential-awaits -- setting, mutation and commit share the transaction
    await query(`/* runPostProofTransaction */ SELECT set_config('lock_timeout', '500ms', true)`)
    await operation({ query })
    await query.commit()
  } catch (err) {
    if (isLockNotAvailable(err)) {
      throw createError(409, 'The post is being updated. Try again.', { cause: err })
    }
    throw err
  }
}
