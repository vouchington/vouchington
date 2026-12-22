import { captureException } from '@sentry/nextjs'
import { captureError } from '@vouchington/sentry/browser'
import { toast } from 'sonner'
import {
  ApiError,
  getApiErrorMessage,
  isExpectedApiError,
  isRateLimitError,
} from '@vouchington/api-client'
import { getCodedRateLimitMessage, getRateLimitMessage } from '@/lib/api/rate-limit-error'

interface OnErrorOptions {
  fallback: string
  /** Replaces server prose for known API error codes while preserving expected-error handling. */
  displayMessageByCode?: Readonly<Record<string, string>>
  tags?: Record<string, string>
  extra?: Record<string, unknown>
  /** Inline callers render the message themselves. */
  display?: 'toast' | 'inline'
  skipSentry?: boolean
}

export default function onError(err: unknown, options: OnErrorOptions): string {
  const { fallback, displayMessageByCode, tags, extra, skipSentry } = options
  let message: string
  const codedMessage =
    err instanceof ApiError && err.code !== undefined ? displayMessageByCode?.[err.code] : undefined
  if (codedMessage !== undefined) {
    message = codedMessage
  } else if (isRateLimitError(err)) {
    message = getCodedRateLimitMessage(err) ?? getRateLimitMessage(err)
  } else if (err instanceof ApiError) {
    message = getApiErrorMessage(err, fallback)
  } else {
    message = fallback
  }
  if (options.display !== 'inline') toast.error(message)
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
