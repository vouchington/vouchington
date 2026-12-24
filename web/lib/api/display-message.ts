import { ApiError, getApiErrorMessage } from '@vouchington/api-client'
import { getSignedOutMessage, isSignedOutError } from './signed-out-error'

export function apiErrorText(error: unknown, fallback: string): string {
  if (isSignedOutError(error)) return getSignedOutMessage(error)
  if (error instanceof ApiError && error.status >= 500 && error.status < 600) return fallback
  return getApiErrorMessage(error, fallback)
}
