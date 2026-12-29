import { ApiError, getApiErrorMessage } from '@vouchington/api-client'
import { getErrorTranslator } from './error-translator'
import { getSignedOutMessage, isSignedOutError } from './signed-out-error'

export function isPostWriteConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'POST_WRITE_SERIALIZATION_CONFLICT'
}

export function apiErrorText(error: unknown, fallback: string): string {
  if (isSignedOutError(error)) return getSignedOutMessage(error)
  if (isPostWriteConflict(error))
    return getErrorTranslator()?.('shared.requestError.postWriteConflict') ?? fallback
  if (error instanceof ApiError && error.status >= 500 && error.status < 600) return fallback
  return getApiErrorMessage(error, fallback)
}
