import createHttpError from 'http-errors'
import { POST_WRITE_SERIALIZATION_CONFLICT } from '@modules/on-error/error-codes'

/** A SERIALIZABLE transaction lost a read/write dependency race; the caller sees 409 and may resubmit. */
export async function conflictOnSerializationFailure<T>(
  work: () => Promise<T>,
  message = 'Conflicting account change; try again',
): Promise<T> {
  try {
    return await work()
  } catch (err) {
    if (!isSerializationFailure(err)) throw err
    throw createHttpError(409, message, { cause: err })
  }
}

export function isSerializationFailure(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '40001'
}

export function throwPostWriteSerializationConflict(error: unknown): never {
  if (!isSerializationFailure(error)) throw error
  throw createHttpError(409, 'Conflicting post change; please retry.', {
    code: POST_WRITE_SERIALIZATION_CONFLICT,
    cause: error,
  })
}
