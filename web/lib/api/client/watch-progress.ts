import { createRecoverableEventSource } from '@/lib/auth/recoverable-event-source'

/** A reconnect can deliver newer progress before the recovery read returns. */
export async function watchProgress<T>(options: {
  url: string
  eventName: string
  signal?: AbortSignal
  read: (signal?: AbortSignal) => Promise<T | undefined>
  accept: (value: T) => boolean
}): Promise<T> {
  const { signal, read, accept } = options
  signal?.throwIfAborted()
  const initial = await read(signal)
  signal?.throwIfAborted()
  if (initial && accept(initial)) return initial

  signal?.throwIfAborted()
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
      signal?.removeEventListener('abort', abort)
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
      fail(signal?.reason)
    }
    signal?.addEventListener('abort', abort, { once: true })
  })
}
