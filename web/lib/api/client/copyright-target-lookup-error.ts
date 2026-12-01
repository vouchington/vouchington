import { ApiError } from '@vouchington/api-client'

/**
 * Why a hosted-material lookup found nothing to select. `unavailable` is a lookup that failed for a
 * reason the claimant cannot fix (an outage or an unexpected error), not a bad link.
 */
export type CopyrightTargetLookupReason =
  | 'invalid-url'
  | 'not-found'
  | 'no-images'
  | 'wrong-surface'
  | 'wrong-kind'
  | 'unavailable'

/** A lookup that failed in a way the claimant can fix; the message is safe to show as is. */
export class CopyrightTargetLookupError extends Error {
  readonly reason: CopyrightTargetLookupReason
  constructor(reason: CopyrightTargetLookupReason, message: string) {
    super(message)
    this.name = 'CopyrightTargetLookupError'
    this.reason = reason
  }
}

/** A missing page or image placement is the claimant's link, not a fault to report. */
export function lookupErrorFor(err: unknown): unknown {
  return err instanceof ApiError && (err.status === 404 || err.status === 422)
    ? new CopyrightTargetLookupError('not-found', err.message)
    : err
}
