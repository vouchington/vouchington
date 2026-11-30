/** Why a hosted-material lookup found nothing to select. */
export type CopyrightTargetLookupReason = 'invalid-url' | 'not-found' | 'no-images'

/** A lookup that failed in a way the claimant can fix; the message is safe to show as is. */
export class CopyrightTargetLookupError extends Error {
  readonly reason: CopyrightTargetLookupReason
  constructor(reason: CopyrightTargetLookupReason, message: string) {
    super(message)
    this.name = 'CopyrightTargetLookupError'
    this.reason = reason
  }
}
