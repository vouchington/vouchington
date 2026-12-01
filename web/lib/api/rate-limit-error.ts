import { type ApiError, isRateLimitError } from '@vouchington/api-client'

function readWaitSeconds(error: ApiError): number | null {
  const data = error.data as Record<string, unknown> | null | undefined
  for (const field of ['retry_after', 'retry_after_seconds']) {
    const value = data?.[field]
    if (typeof value === 'number' && value > 0) return value
  }
  return null
}

function formatWait(seconds: number): string {
  return `Please wait ${seconds} ${seconds === 1 ? 'second' : 'seconds'} and try again.`
}

export function getRateLimitMessage(error: ApiError): string {
  const wait = readWaitSeconds(error)
  return wait === null
    ? 'Too many requests. Please try again later.'
    : `Too many requests. ${formatWait(wait)}`
}

/**
 * Message for a 429 that carries its own code (such as a contribution quota). The server text
 * says which limit was hit, so it replaces the generic copy, with the wait added when sent.
 */
export function getCodedRateLimitMessage(error: ApiError): string | null {
  if (error.code === undefined || error.message.length === 0) return null
  const wait = readWaitSeconds(error)
  return wait === null ? error.message : `${error.message} ${formatWait(wait)}`
}

/** The server already sent a code inside the minimum interval, so one is waiting in the inbox. */
export function isEmailCodeRecentlySentError(error: unknown): error is ApiError {
  return isRateLimitError(error) && error.code === 'email_code_recently_sent'
}
