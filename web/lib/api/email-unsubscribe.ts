import { ApiError } from '@vouchington/api-client'

export type EmailCategory = 'community_digest' | 'news_digest' | 'outcome_emails'

// ApiError promotes data.message to Error.message, which can expose the signed URL in the stack.
export function unsubscribeRequestError(err: unknown): Error {
  // ast-grep-ignore: web-english -- diagnostic only, the form shows translated failure or retry text.
  const message = 'Email unsubscribe request failed'
  if (!(err instanceof ApiError)) return new Error(message)

  const data: { code?: string; retry_after?: number } = {}
  if (typeof err.code === 'string') data.code = err.code
  const body = err.data
  if (body && typeof body === 'object' && 'retry_after' in body) {
    const seconds = body.retry_after
    if (typeof seconds === 'number' && Number.isFinite(seconds)) data.retry_after = seconds
  }
  return new ApiError(message, err.status, data)
}
