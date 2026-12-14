export function isPostgresLockContentionError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('code' in err)) return false
  const { code } = err as { code?: unknown }
  return code === '55P03' || code === '40P01'
}

/**
 * Retries a single bounded page when PostgreSQL refuses or aborts it on lock contention
 * (`55P03` / `40P01`) or when the caller asks for another attempt after contention.
 */
export async function retryOnLockContention<T>(
  maxRetries: number,
  run: (attempt: number, isFinalAttempt: boolean) => Promise<{ result: T; retry?: boolean }>,
): Promise<T> {
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) {
    throw new RangeError('maxRetries must be a non-negative integer')
  }
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const isFinalAttempt = attempt === maxRetries
    try {
      // oxlint-disable-next-line no-await-in-loop -- bounded sequential retry after rollback on lock contention
      const outcome = await run(attempt, isFinalAttempt)
      if (!outcome.retry || isFinalAttempt) return outcome.result
    } catch (err) {
      if (!isPostgresLockContentionError(err) || isFinalAttempt) throw err
    }
  }
  throw new Error('Lock contention retry loop exited unexpectedly')
}
