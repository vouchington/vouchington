import { isDeadlockDetected } from '@vouchington/postgres'
import createHttpError from 'http-errors'

export async function conflictOnRelationDeadlock<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (err) {
    if (!isDeadlockDetected(err)) throw err
    throw createHttpError(409, 'Conflicting relation change', { cause: err })
  }
}
