/**
 * A job read its row on the replica and found nothing. Either the replica has not received the write
 * yet, or the row was deleted; the job cannot tell which, so its queue retries it. The 404 keeps the
 * attempts out of error reports, because a deleted row is ordinary.
 */
export class ReplicaRowMissingError extends Error {
  override readonly name = 'ReplicaRowMissingError'
  readonly status = 404

  constructor(entity: string, id: string) {
    super(`${entity} ${id} is not on the replica`)
  }
}

/**
 * The replica has not received a write that the primary already has, so the job must not use what it
 * read there. Unlike a missing row this is never ordinary, so the last attempt is reported.
 */
export class ReplicaBehindError extends Error {
  override readonly name = 'ReplicaBehindError'
  readonly status = 409

  constructor(entity: string, id: string) {
    super(`The replica is behind the primary for ${entity} ${id}`)
  }
}

type AttemptedJob = { attemptsMade: number; opts: { attempts?: number } }

/**
 * Rethrows a missing row or a replica that is behind, so the queue retries. On the last attempt a
 * missing row ends the job quietly, and a replica that is still behind fails it with an error that
 * has no status, which error reporting therefore keeps.
 */
export async function settleMissingReplicaRow<T>(
  job: AttemptedJob,
  run: () => Promise<T> | T,
): Promise<T | null> {
  try {
    return await run()
  } catch (err) {
    const isFinalAttempt = () => job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
    if (err instanceof ReplicaRowMissingError && isFinalAttempt()) return null
    if (err instanceof ReplicaBehindError && isFinalAttempt())
      throw new Error(`${err.message} after the last attempt`, { cause: err })
    throw err
  }
}
