import { ApiError } from '@vouchington/api-client'

export type EmailCategory = 'community_digest' | 'news_digest' | 'outcome_emails'

// Keep request details, including the signed token, out of error reports.
export function unsubscribeRequestError(err: unknown): Error {
  return new Error('Email unsubscribe request failed', {
    cause: err instanceof ApiError ? err.status : 'network',
  })
}
