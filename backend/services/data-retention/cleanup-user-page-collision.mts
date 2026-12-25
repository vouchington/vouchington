import { isDeadlockDetected } from '@vouchington/postgres'
import onError from '@modules/on-error'

/** The owned user transaction has already disposed; stop this pass, not the next scheduled tick. */
export function reportScheduledUserPurgeCollision(err: unknown): undefined {
  if (!(err instanceof Error)) throw err
  if (!isDeadlockDetected(err)) throw err
  onError(err)
  return undefined
}
