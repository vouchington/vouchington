import { ApiError, getApiErrorMessage } from '@vouchington/api-client'

export function apiErrorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status >= 500 && error.status < 600) return fallback
  return getApiErrorMessage(error, fallback)
}
