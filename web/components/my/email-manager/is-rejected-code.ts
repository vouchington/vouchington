import { ApiError } from '@vouchington/api-client'

/** False when the request failed for another reason, so that the same code can be sent again. */
export function isRejectedVerificationCode(err: unknown): boolean {
  return err instanceof ApiError && err.status === 400 && err.code !== 'EMAIL_ADDRESS_LIMIT_REACHED'
}
