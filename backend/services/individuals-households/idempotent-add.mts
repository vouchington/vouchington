import { createCodedError } from '@vouchington/sentry'
import { IDEMPOTENCY_KEY_REUSED } from '@modules/on-error/error-codes'

export type IdempotentAddOptions = {
  /** The client's key for this add. A retry with the same key stores nothing new. */
  idempotencyKey?: string | null
}

/**
 * Compares the topic only: the other fields of the stored row can have been edited since the add.
 */
export function assertReplayedTopic(storedTopicId: string, requestedTopicId: string): void {
  // PostgreSQL returns lowercase UUIDs; a request may send uppercase ones.
  if (storedTopicId === requestedTopicId.toLowerCase()) return
  throw createCodedError(
    409,
    'This Idempotency-Key was already used for a different request.',
    IDEMPOTENCY_KEY_REUSED,
  )
}
