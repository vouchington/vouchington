import { isDeadlockDetected, isSerializationFailure } from '@vouchington/postgres'
import { COPYRIGHT_EMAIL_THREAD_CHANGED } from '@modules/on-error/error-codes'
import createError from 'http-errors'

export function copyrightEmailThreadChangedError(cause?: unknown) {
  return createError(409, 'Copyright email thread changed; retry staff approval', {
    cause,
    code: COPYRIGHT_EMAIL_THREAD_CHANGED,
  })
}

/** An association or decision raced another legal update. */
export function throwIfCopyrightEmailThreadWriteConflict(err: unknown): void {
  if (isSerializationFailure(err) || isDeadlockDetected(err))
    throw copyrightEmailThreadChangedError(err)
}
