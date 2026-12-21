import { createRecoverableEventSource } from '@/lib/auth/recoverable-event-source'

const FINAL_READ_TIMEOUT_MS = 5000

interface ProgressOptions<T> {
  url: string
  eventName: string
  signal?: AbortSignal
  read: (signal: AbortSignal) => Promise<T | undefined>
  finalRead?: (signal: AbortSignal) => Promise<T>
  accept: (value: T) => boolean
  timeoutMs: number
  timeoutError: Error
  resetOnEvent?: boolean
}

// A read can be awaiting shared session renewal, which outlives this view's request.
async function readUntilAborted<T>(
  read: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted()
  const cancelled = Promise.withResolvers<never>()
  function abort() {
    cancelled.reject(new DOMException('Aborted', 'AbortError'))
  }
  signal.addEventListener('abort', abort, { once: true })
  try {
    return await Promise.race([read(signal), cancelled.promise])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

export async function watchProgress<T>(options: ProgressOptions<T>): Promise<T> {
  const { signal, read, accept, timeoutError } = options
  signal?.throwIfAborted()
  const deadline = new AbortController()
  const waitSignal = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal
  let subscribed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  function resetDeadline() {
    clearTimeout(timer)
    // timer-allow: Stop at the upload deadline or after 60 seconds without an import frame.
    timer = setTimeout(() => deadline.abort(), options.timeoutMs)
  }
  resetDeadline()
  try {
    const initial = await readUntilAborted(read, waitSignal)
    waitSignal.throwIfAborted()
    if (initial && accept(initial)) return initial
    waitSignal.throwIfAborted()
    subscribed = true
    return await followStream(options, waitSignal, resetDeadline)
  } catch (err) {
    signal?.throwIfAborted()
    if (!deadline.signal.aborted) throw err
    // Only a subscribed wait can miss a frame. Don't bypass an initial Retry-After.
    if (!subscribed) throw timeoutError
  } finally {
    clearTimeout(timer)
  }

  const latest = await readFinalStatus(options.finalRead ?? read, signal, timeoutError)
  if (latest && accept(latest)) return latest
  throw timeoutError
}

export async function readFinalStatus<T>(
  read: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal | undefined,
  timeoutError: Error,
): Promise<T> {
  const final = new AbortController()
  const finalSignal = signal ? AbortSignal.any([signal, final.signal]) : final.signal
  // timer-allow: Bound all final status attempts together to five seconds.
  const finalTimer = setTimeout(() => final.abort(), FINAL_READ_TIMEOUT_MS)
  try {
    const latest = await readUntilAborted(read, finalSignal)
    finalSignal.throwIfAborted()
    return latest
  } catch (err) {
    signal?.throwIfAborted()
    if (!final.signal.aborted) throw err
  } finally {
    clearTimeout(finalTimer)
  }
  throw timeoutError
}

export function waitForStatusRetry(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    // timer-allow: Retry failed reads at most twice within the upload or import deadline.
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    function abort() {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

/** A reconnect can deliver newer progress before the recovery read returns. */
function followStream<T>(
  options: ProgressOptions<T>,
  signal: AbortSignal,
  resetDeadline: () => void,
): Promise<T> {
  const { read, accept } = options
  return new Promise<T>((resolve, reject) => {
    let active = true
    let recovery: AbortController | undefined
    const stream = createRecoverableEventSource({
      url: options.url,
      eventName: options.eventName,
      isCurrent: () => active,
      onEvent(event) {
        if (!active) return
        recovery?.abort()
        if (options.resetOnEvent) resetDeadline()
        try {
          receive(JSON.parse(String(event.data)) as T)
        } catch (err) {
          fail(err)
        }
      },
      onError(source) {
        if (!active || !stream.isCurrentSource(source)) return
        recovery?.abort()
        const request = new AbortController()
        recovery = request
        void read(request.signal)
          .then(value => {
            if (!active || request.signal.aborted) return
            if (value) receive(value)
            if (!active || source.readyState !== EventSource.CLOSED) return
            stream.recoverClosed(source)
            if (stream.isCurrentSource(source)) fail(new Error('Progress stream disconnected'))
          })
          .catch((err: unknown) => {
            if (active && !request.signal.aborted) fail(err)
          })
      },
    })
    function close() {
      active = false
      recovery?.abort()
      signal.removeEventListener('abort', abort)
      stream.close()
    }
    function receive(value: T) {
      if (accept(value)) {
        close()
        resolve(value)
      }
    }
    function fail(err: unknown) {
      close()
      reject(err instanceof Error ? err : new Error('Progress stream failed'))
    }
    function abort() {
      fail(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}
