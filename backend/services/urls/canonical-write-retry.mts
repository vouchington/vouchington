import { isDeadlockDetected, isForeignKeyViolation } from '@vouchington/postgres'
import { canonicalWorkConfig, getCanonicalRewriteAttempts } from './canonical-work-limits.mts'

/** Retry only a transaction owned by the caller; borrowed transactions cannot be restarted here. */
export async function retryCanonicalWrite<T>(writeTransaction: () => Promise<T>): Promise<T> {
  await canonicalWorkConfig.waitForInitialization()
  const maxAttempts = getCanonicalRewriteAttempts()
  for (let attempt = 1; attempt < maxAttempts; attempt += 1) {
    try {
      return await writeTransaction() // oxlint-disable-line no-await-in-loop -- each attempt starts a new transaction and rereads the current roots.
    } catch (err) {
      if (!isCanonicalWriteConflict(err)) throw err
    }
  }
  return writeTransaction()
}

export function isCanonicalWriteConflict(error: unknown): boolean {
  return isDeadlockDetected(error) || isForeignKeyViolation(error, 'fk_urls__canonical_root')
}
