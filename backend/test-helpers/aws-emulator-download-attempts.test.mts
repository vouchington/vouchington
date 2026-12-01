import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startWithDownloadRetry, type DownloadAttempt } from './aws-emulator-download-attempts.mts'
import {
  AwsEmulatorDigestMismatchError,
  AwsEmulatorDownloadError,
} from './aws-emulator-download-errors.mts'

const URL = 'https://downloads.example.test/aws-emulator.deb'
const DEADLINE_MS = 1

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>

function hangsUntilAborted(_url: string, init: { signal: AbortSignal }): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason as Error), { once: true })
  })
}

/** A start function that downloads through the attempt's tracked fetch, like the package does. */
function downloadsWith(fetches: Fetch[], onAttempt: (n: number) => void = () => {}) {
  let attempts = 0
  return async (attempt: DownloadAttempt): Promise<string> => {
    const fetchFn = fetches[attempts]
    attempts += 1
    onAttempt(attempts)
    if (fetchFn === undefined) throw new Error('unexpected extra attempt')
    const response = await attempt.track(fetchFn)(URL, { signal: attempt.signal })
    if (!response.ok) throw new Error(`AWS Emulator download failed: ${response.status} ${URL}`)
    await response.arrayBuffer()
    return 'started'
  }
}

const EXPECTED = 'e'.repeat(64)
const FIRST_ACTUAL = 'a'.repeat(64)
const SECOND_ACTUAL = 'b'.repeat(64)

/** A download that completes, then fails the way the package reports a digest mismatch. */
function downloadsThenVerifies(outcomes: Fetch[], actuals: string[], log: string[] = []) {
  const download = downloadsWith(outcomes, n => log.push(`attempt ${n}`))
  let verified = 0
  return async (attempt: DownloadAttempt): Promise<string> => {
    await download(attempt)
    const actual = actuals[verified++]
    if (actual !== EXPECTED) {
      throw new Error(`AWS Emulator package digest ${actual} does not match pinned ${EXPECTED}`)
    }
    return 'started'
  }
}

const ok: Fetch = () => Promise.resolve(new Response('package'))
const status =
  (code: number): Fetch =>
  () =>
    Promise.resolve(new Response('', { status: code }))

describe('AWS Emulator download attempts', () => {
  let stderr: string[]
  beforeEach(() => {
    stderr = []
    vi.spyOn(process.stderr, 'write').mockImplementation(chunk => {
      stderr.push(String(chunk))
      return true
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts once more after a stalled attempt and returns the retry', async () => {
    const started = startWithDownloadRetry(downloadsWith([hangsUntilAborted, ok]), {
      deadlineMs: DEADLINE_MS,
    })
    await expect(started).resolves.toBe('started')
    expect(stderr.join('')).toContain(`download attempt 1/2 of ${URL} failed (stalled after 1ms)`)
  })

  it('fails with the URL, cause and attempt count when both attempts stall', async () => {
    const started = startWithDownloadRetry(downloadsWith([hangsUntilAborted, hangsUntilAborted]), {
      deadlineMs: DEADLINE_MS,
    })
    const failure = started.catch((err: unknown) => err)
    expect(await failure).toMatchObject({
      name: 'AwsEmulatorDownloadError',
      url: URL,
      attempts: 2,
      maxAttempts: 2,
      reason: 'stalled after 1ms',
    })
  })

  it.each([500, 503, 408, 429])('retries HTTP %i once', async code => {
    await expect(startWithDownloadRetry(downloadsWith([status(code), ok]))).resolves.toBe('started')
  })

  it.each([400, 403, 404])('fails at once on HTTP %i', async code => {
    let attempts = 0
    const failure = await startWithDownloadRetry(
      downloadsWith([status(code), ok], n => (attempts = n)),
    ).catch((err: unknown) => err)
    expect(failure).toBeInstanceOf(AwsEmulatorDownloadError)
    expect(failure).toMatchObject({ url: URL, attempts: 1, reason: `HTTP ${code}` })
    expect(attempts).toBe(1)
  })

  it('names the last status when a transient status repeats', async () => {
    await expect(
      startWithDownloadRetry(downloadsWith([status(503), status(502)])),
    ).rejects.toMatchObject({ url: URL, attempts: 2, maxAttempts: 2, reason: 'HTTP 502' })
  })

  it('retries a transport error', async () => {
    const refused: Fetch = () => Promise.reject(new TypeError('fetch failed'))
    await expect(startWithDownloadRetry(downloadsWith([refused, ok]))).resolves.toBe('started')
  })

  it('retries a connection that resets while the body streams', async () => {
    const resets: Fetch = () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            pull: controller => controller.error(new TypeError('terminated')),
          }),
        ),
      )
    await expect(startWithDownloadRetry(downloadsWith([resets, ok]))).resolves.toBe('started')
  })

  it('names the transport cause that undici hides behind fetch failed', async () => {
    const reset: Fetch = () =>
      Promise.reject(
        new TypeError('fetch failed', {
          cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
        }),
      )
    await expect(startWithDownloadRetry(downloadsWith([reset, reset]))).rejects.toMatchObject({
      url: URL,
      attempts: 2,
      reason: 'fetch failed (ECONNRESET: read ECONNRESET)',
    })
  })

  it('surfaces a failure after the download finished unchanged and unretried', async () => {
    const failure = new Error('AWS Emulator at https://127.0.0.1:1 answered health with 503')
    let attempts = 0
    const start = async (attempt: DownloadAttempt) => {
      attempts += 1
      const response = await attempt.track(ok)(URL, { signal: attempt.signal })
      await response.arrayBuffer()
      throw failure
    }
    await expect(startWithDownloadRetry(start)).rejects.toBe(failure)
    expect(attempts).toBe(1)
  })

  it('rethrows a failure that never reached the download unchanged', async () => {
    const failure = new Error('docker is not running')
    await expect(startWithDownloadRetry(() => Promise.reject(failure))).rejects.toBe(failure)
  })

  it('stops the running attempt and does not retry once cancelled', async () => {
    const cancel = new AbortController()
    let attempts = 0
    const started = startWithDownloadRetry(
      downloadsWith([hangsUntilAborted, ok], n => (attempts = n)),
      {
        cancel: cancel.signal,
      },
    )
    const failure = started.catch((err: unknown) => err)
    await Promise.resolve()
    cancel.abort(new Error('closing'))
    expect(await failure).toMatchObject({ url: URL, attempts: 1 })
    expect(attempts).toBe(1)
  })

  it('discards the unverified package and starts once more after a digest mismatch', async () => {
    const log: string[] = []
    const started = startWithDownloadRetry(
      downloadsThenVerifies([ok, ok], [FIRST_ACTUAL, EXPECTED], log),
      { discardUnverified: () => Promise.resolve(log.push('discard')).then(() => undefined) },
    )
    await expect(started).resolves.toBe('started')
    expect(log).toEqual(['attempt 1', 'discard', 'attempt 2'])
  })

  it('fails naming the expected digest and both actuals after two mismatches', async () => {
    const log: string[] = []
    const failure = await startWithDownloadRetry(
      downloadsThenVerifies([ok, ok], [FIRST_ACTUAL, SECOND_ACTUAL], log),
    ).catch((err: unknown) => err)
    expect(failure).toBeInstanceOf(AwsEmulatorDigestMismatchError)
    expect(failure).toMatchObject({
      expected: EXPECTED,
      actuals: [FIRST_ACTUAL, SECOND_ACTUAL],
      attempts: 2,
      maxAttempts: 2,
    })
    expect(log).toEqual(['attempt 1', 'attempt 2'])
  })

  it('counts a mismatch and a following 5xx against the same two attempts', async () => {
    const log: string[] = []
    const failure = await startWithDownloadRetry(
      downloadsThenVerifies([ok, status(503), ok], [FIRST_ACTUAL, EXPECTED], log),
    ).catch((err: unknown) => err)
    expect(failure).toBeInstanceOf(AwsEmulatorDownloadError)
    expect(failure).toMatchObject({ attempts: 2, maxAttempts: 2, reason: 'HTTP 503' })
    expect(log).toEqual(['attempt 1', 'attempt 2'])
  })

  it('starts no second attempt when the run closes while the package is discarded', async () => {
    const log: string[] = []
    const cancel = new AbortController()
    const failure = await startWithDownloadRetry(
      downloadsThenVerifies([ok, ok], [FIRST_ACTUAL, EXPECTED], log),
      {
        cancel: cancel.signal,
        discardUnverified: () => {
          cancel.abort(new Error('closing'))
          return Promise.resolve()
        },
      },
    ).catch((err: unknown) => err)
    expect(failure).not.toBeInstanceOf(AwsEmulatorDigestMismatchError)
    expect(log).toEqual(['attempt 1'])
  })

  it('lists only the digests of attempts that reached verification, within two fetches', async () => {
    const log: string[] = []
    const failure = await startWithDownloadRetry(
      downloadsThenVerifies([status(503), ok, ok], [FIRST_ACTUAL, EXPECTED], log),
    ).catch((err: unknown) => err)
    expect(failure).toBeInstanceOf(AwsEmulatorDigestMismatchError)
    expect(failure).toMatchObject({ actuals: [FIRST_ACTUAL], attempts: 2, maxAttempts: 2 })
    expect(log).toEqual(['attempt 1', 'attempt 2'])
  })

  it('does not retry a 404 into a second download', async () => {
    const log: string[] = []
    const failure = await startWithDownloadRetry(
      downloadsThenVerifies([status(404), ok], [EXPECTED], log),
    ).catch((err: unknown) => err)
    expect(failure).toMatchObject({ attempts: 1, reason: 'HTTP 404' })
    expect(log).toEqual(['attempt 1'])
  })
})
