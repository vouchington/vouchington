import { ApiError } from '@vouchington/api-client'
import { getErrorTranslator } from './error-translator'

/** The session ended while the page was open: signed out in another tab, or from another device. */
export function isSignedOutError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 401 && error.code === 'AUTH_REQUIRED'
}

export function getSignedOutMessage(error: ApiError): string {
  return getErrorTranslator()?.('shared.signedOut.tryAgain') ?? error.message
}

/** For errors shown next to a form, where the action has its own message for other failures. */
export function signedOutMessageOr(error: unknown, message: string): string {
  return isSignedOutError(error) ? getSignedOutMessage(error) : message
}
