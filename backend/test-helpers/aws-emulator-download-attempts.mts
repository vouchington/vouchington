import {
  AwsEmulatorDigestMismatchError,
  AwsEmulatorDownloadError,
  parseDigestMismatch,
} from './aws-emulator-download-errors.mts'

/**
 * One AWS Emulator package download that has not finished within this is a stall, not latency:
 * a healthy download and start finishes in 18-20s on a CI runner, while a stalled one sat
 * until the package's own 180s download deadline and failed the whole shard's global setup with
 * no test file started (run 45776409861, shard 7).
 */
export const AWS_EMULATOR_DOWNLOAD_ATTEMPT_DEADLINE_MS = 45_000

/** The first try plus one restart. A stalled host fails in at most 90s, inside the package's own 180s. */
export const AWS_EMULATOR_DOWNLOAD_ATTEMPTS = 2

type FetchFn = (url: string, init: { signal: AbortSignal }) => Promise<Response>

/** What one attempt saw of the package download; absent when the package was already cached. */
type DownloadTrace = { url: string; status?: number; transportError?: unknown }

export type DownloadAttempt = {
  /** Aborts when the attempt deadline passes or the caller cancels. */
  signal: AbortSignal
  /** Wraps the fetch handed to the package so the attempt knows which URL failed and how. */
  track: (fetchFn: FetchFn) => FetchFn
}

/** A transient status is worth another attempt; any other 4xx repeats on every attempt. */
export function isRetryableDownloadStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429
}

/**
 * Reports a body read that fails mid-transfer, which is a transport error, not a bad package, and
 * the end of the body, after which the download is over.
 */
function observeBody(
  response: Response,
  on: { error: (err: unknown) => void; done: () => void },
): Response {
  if (response.body === null) return response
  const reader = response.body.getReader()
  // A zero high-water mark reads only when the consumer asks, so a response nobody reads is never
  // mistaken for a finished download.
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const chunk = await reader.read()
          if (chunk.done) {
            on.done()
            controller.close()
          } else controller.enqueue(chunk.value)
        } catch (err) {
          on.error(err)
          controller.error(err)
        }
      },
      cancel: reason => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  )
  return new Response(body, response)
}

/** The message plus undici's cause (ECONNRESET, ENOTFOUND, a TLS error), which `fetch failed` hides. */
function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err)
  const { cause } = err
  if (!(cause instanceof Error)) return err.message
  const code = (cause as { code?: unknown }).code
  return `${err.message} (${typeof code === 'string' ? `${code}: ` : ''}${cause.message})`
}

/**
 * Runs `start` under a per-attempt deadline and starts it again only for a stall, a transport
 * error, a 5xx, 408 or 429 answer, or a digest mismatch, within one budget of `attempts` in total.
 * A mismatch calls `discardUnverified` so the next attempt downloads fresh bytes, and a second
 * one throws `AwsEmulatorDigestMismatchError` naming the expected and every actual digest. Any
 * other 4xx, or a failure that did not touch the download, or that comes after its body ended, is
 * thrown unchanged at once, so a real fault is never retried into a slower failure. A failed
 * download throws `AwsEmulatorDownloadError`. `cancel` aborts the running attempt and stops the
 * retries, so a closing test run is left with nothing pending.
 */
export async function startWithDownloadRetry<T>(
  start: (attempt: DownloadAttempt) => Promise<T>,
  options: {
    attempts?: number
    deadlineMs?: number
    cancel?: AbortSignal
    discardUnverified?: () => Promise<void>
  } = {},
): Promise<T> {
  const maxAttempts = options.attempts ?? AWS_EMULATOR_DOWNLOAD_ATTEMPTS
  const deadlineMs = options.deadlineMs ?? AWS_EMULATOR_DOWNLOAD_ATTEMPT_DEADLINE_MS
  const mismatchedDigests: string[] = []
  // Read fresh each time: the run can close while an attempt or a discard is awaited.
  const isCancelled = (): boolean => options.cancel?.aborted === true
  for (let attempt = 1; ; attempt++) {
    // The runtime owns the timer behind AbortSignal.timeout; it is unref'd and holds no listener
    // once the attempt ends, so a closing run neither waits on it nor sees it fire.
    const deadline = AbortSignal.timeout(deadlineMs)
    const signal = options.cancel ? AbortSignal.any([deadline, options.cancel]) : deadline
    let trace: DownloadTrace | undefined
    try {
      return await start({
        signal,
        track: fetchFn => async (url, init) => {
          trace = { url }
          try {
            const response = await fetchFn(url, init)
            trace = { url, status: response.status }
            return observeBody(response, {
              error: err => {
                trace = { url, status: response.status, transportError: err }
              },
              // A digest, extraction, spawn or health failure after this is not the download's.
              done: () => {
                trace = undefined
              },
            })
          } catch (err) {
            trace = { url, transportError: err }
            throw err
          }
        },
      })
    } catch (err) {
      const mismatch = parseDigestMismatch(err)
      if (mismatch !== undefined && !isCancelled()) {
        mismatchedDigests.push(mismatch.actual)
        if (attempt >= maxAttempts) {
          throw new AwsEmulatorDigestMismatchError(
            mismatch.expected,
            mismatchedDigests,
            attempt,
            maxAttempts,
            { cause: err },
          )
        }
        await options.discardUnverified?.()
        // A run that closed while the package was being discarded starts no further attempt.
        if (isCancelled()) throw err
        process.stderr.write(
          `[aws-emulator] download attempt ${attempt}/${maxAttempts} had digest ${mismatch.actual}, expected ${mismatch.expected}; retrying\n`,
        )
        continue
      }
      if (trace === undefined) throw err
      const cancelled = isCancelled()
      const stalled = deadline.aborted && !cancelled
      const { status, url } = trace
      const retryable =
        !cancelled &&
        (stalled ||
          trace.transportError !== undefined ||
          (status !== undefined && isRetryableDownloadStatus(status)))
      let reason = describeError(trace.transportError ?? err)
      if (stalled) reason = `stalled after ${deadlineMs}ms`
      else if (status !== undefined && status >= 400) reason = `HTTP ${status}`
      if (!retryable || attempt >= maxAttempts) {
        throw new AwsEmulatorDownloadError(url, attempt, maxAttempts, reason, { cause: err })
      }
      process.stderr.write(
        `[aws-emulator] download attempt ${attempt}/${maxAttempts} of ${url} failed (${reason}); retrying\n`,
      )
    }
  }
}
