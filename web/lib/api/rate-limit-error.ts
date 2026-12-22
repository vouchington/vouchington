import { type ApiError, isRateLimitError } from '@vouchington/api-client'
import type { Translator } from '@ts-shared/ui-messages'

let translate: Translator | null = null

/** Error handlers run outside React, so the page shell hands them its translator. */
export function setRateLimitTranslator(translator: Translator | null): void {
  translate = translator
}

function readWaitSeconds(error: ApiError): number | null {
  const data = error.data as Record<string, unknown> | null | undefined
  for (const field of ['retry_after', 'retry_after_seconds']) {
    const value = data?.[field]
    if (typeof value === 'number' && value > 0) return value
  }
  return null
}

export function getRateLimitMessage(error: ApiError): string {
  if (translate === null) return error.message
  const seconds = readWaitSeconds(error)
  return seconds === null
    ? translate('shared.rateLimit.retryLater')
    : translate('shared.rateLimit.retryAfter', { seconds })
}

/**
 * Message for a 429 that carries its own code (such as a contribution quota). The server text
 * says which limit was hit, so it replaces the generic copy, with the wait added when sent.
 */
export function getCodedRateLimitMessage(error: ApiError): string | null {
  if (error.code === undefined || error.message.length === 0) return null
  const seconds = readWaitSeconds(error)
  return seconds === null || translate === null
    ? error.message
    : `${error.message} ${translate('shared.rateLimit.wait', { seconds })}`
}

/** The server already sent a code inside the minimum interval, so one is waiting in the inbox. */
export function isEmailCodeRecentlySentError(error: unknown): error is ApiError {
  return isRateLimitError(error) && error.code === 'email_code_recently_sent'
}
