import { apiErrorText } from '@/lib/api/display-message'
import { captureException } from '@sentry/nextjs'
import { captureError } from '@vouchington/sentry/browser'
import { toast } from 'sonner'
import { ApiError, isExpectedApiError, isRateLimitError } from '@vouchington/api-client'
import { getCodedRateLimitMessage, getRateLimitMessage } from '@/lib/api/rate-limit-error'
import { isSignedOutError } from '@/lib/api/signed-out-error'
import { toastSignedOut } from './toast-signed-out'

interface OnErrorOptions {
  fallback: string
  /** Use only local copy for sensitive requests, including rate limits. */
  useServerMessage?: boolean
  /** Replaces server prose for known API error codes while preserving expected-error handling. */
  displayMessageByCode?: Readonly<Record<string, string>>
  tags?: Record<string, string>
  extra?: Record<string, unknown>
  /** `inline` suppresses the toast. Callers may display the returned message or stay silent. */
  display?: 'toast' | 'inline'
  skipSentry?: boolean
}

export default function onError(err: unknown, options: OnErrorOptions): string {
  const { fallback, displayMessageByCode, tags, extra, skipSentry } = options
  let message: string
  const codedMessage =
    err instanceof ApiError && err.code !== undefined ? displayMessageByCode?.[err.code] : undefined
  if (options.useServerMessage === false) {
    message = isRateLimitError(err) ? getRateLimitMessage(err) : fallback
  } else if (codedMessage !== undefined) {
    message = codedMessage
  } else if (isRateLimitError(err)) {
    message = getCodedRateLimitMessage(err) ?? getRateLimitMessage(err)
  } else {
    message = apiErrorText(err, fallback)
  }
  if (options.display !== 'inline') {
    if (options.useServerMessage !== false && isSignedOutError(err)) toastSignedOut(message)
    else toast.error(message)
  }
  if (!skipSentry) {
    captureError({ captureException }, err, {
      fallbackMessage: fallback,
      tags,
      extra,
      isExpected: isExpectedApiError,
    })
  }
  return message
}
