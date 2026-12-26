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

type AttemptedJob = { attemptsMade: number; opts: { attempts?: number } }

/** Rethrows a missing row so the queue retries, and ends the job quietly on its last attempt. */
export async function settleMissingReplicaRow<T>(
  job: AttemptedJob,
  run: () => Promise<T> | T,
): Promise<T | null> {
  try {
    return await run()
  } catch (err) {
    const isFinalAttempt = () => job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
    if (err instanceof ReplicaRowMissingError && isFinalAttempt()) return null
    throw err
  }
}
