const MAX_TRANSACTION_ATTEMPTS = 3

/** Each callback owns its transaction or runs as one autocommitted statement. */
export async function retryDataRequestDeadlock<T>(operation: () => Promise<T>): Promise<T> {
  // A split can advance from the attempt attach to the request attach between retries.
  for (let attempt = 1; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- Wait for rollback before retrying.
      return await operation()
    } catch (err) {
      if ((err as { code?: string } | null)?.code !== '40P01') throw err
    }
  }
  return operation()
}
