import { POST_WRITE_SERIALIZATION_CONFLICT } from '@modules/on-error/error-codes'

// Background workers also write to the test database. Model a caller retrying a conflict once.
export async function retryPostWriteForTest<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== POST_WRITE_SERIALIZATION_CONFLICT) throw err
    return write()
  }
}
