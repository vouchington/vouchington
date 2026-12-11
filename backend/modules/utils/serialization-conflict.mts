import createHttpError from 'http-errors'

/** A SERIALIZABLE transaction lost a read/write dependency race; the caller sees 409 and may resubmit. */
export async function conflictOnSerializationFailure<T>(
  work: () => Promise<T>,
  message = 'Conflicting account change; try again',
): Promise<T> {
  try {
    return await work()
  } catch (err) {
    return throwSerializationConflict(err, message)
  }
}

export function throwSerializationConflict(error: unknown, message: string): never {
  if ((error as { code?: string } | null)?.code !== '40001') throw error
  throw createHttpError(409, message, { cause: error })
}
