import { AsyncLocalStorage } from 'node:async_hooks'

const retryReportsFailure = new AsyncLocalStorage<true>()

class BloomRetryReportedError extends Error {
  readonly tags = { suppressLogging: true }

  constructor(cause: Error) {
    super(cause.message, { cause })
  }
}

/** Runs a covering-rebuild enqueue whose failure the invalidation retry reports, not the queue. */
export function runReportedByBloomRetry<T>(work: () => Promise<T>): Promise<T> {
  return retryReportsFailure.run(true, work)
}

/** Silences the queue's report of an enqueue the retry reports. The rejection is unchanged. */
export function silenceForBloomRetry(error: Error): Error {
  return retryReportsFailure.getStore() ? new BloomRetryReportedError(error) : error
}
