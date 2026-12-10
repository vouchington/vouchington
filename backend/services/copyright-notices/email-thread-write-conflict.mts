import { COPYRIGHT_EMAIL_THREAD_CHANGED } from '@modules/on-error/error-codes'
import createError from 'http-errors'

export function copyrightEmailThreadChangedError(cause?: unknown) {
  return Object.assign(
    createError(409, 'Copyright email thread changed; retry staff approval', { cause }),
    {
      code: COPYRIGHT_EMAIL_THREAD_CHANGED,
    },
  )
}

/** An association or decision raced another legal update. */
export function throwIfCopyrightEmailThreadWriteConflict(err: unknown): void {
  const failure = err as { code?: string; message?: string } | null
  if (
    failure?.code === '40001' ||
    failure?.code === '40P01' ||
    (failure?.code === '23514' &&
      failure.message === 'erased copyright case cannot acquire an email intake')
  )
    throw copyrightEmailThreadChangedError(err)
}
