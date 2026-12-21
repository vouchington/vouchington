const FINAL_READ_TIMEOUT_MS = 5000

// A read can be awaiting shared session renewal, which outlives this view's request.
export async function readUntilAborted<T>(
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
