// The standalone smoke build emits about 250 KiB. Leave room for populated lists
// and translations, but never queue an unbounded second branch of a response.
const MAX_HOME_BYTES = 1024 * 1024
const REPLAY_BYTES = 16 * 1024

function completeHome(html: string): boolean {
  // Pin the observed production document, including its two already-resolved
  // framework boundaries. A pending shell, client handoff or additional boundary
  // must be reviewed before it can be shared, even if the stream ends normally.
  return (
    html.startsWith('<!DOCTYPE html><html data-voucha-public-document="1" ') &&
    html.includes(' data-voucha-home="ready"') &&
    html.includes(' data-voucha-home-aside="ready"') &&
    html.endsWith('</body></html>') &&
    html.split('<!--$', 4).length === 3 &&
    html.split('<!--$-->', 4).length === 3 &&
    html.split('<!--/$-->', 4).length === 3
  )
}

function resumeBody(
  prefix: Uint8Array,
  overflow: Uint8Array,
  reader: ReadableStreamDefaultReader<Uint8Array>,
) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (prefix.length) controller.enqueue(prefix)
      controller.enqueue(overflow)
    },
    async pull(controller) {
      const { done, value } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
}

export async function holdHomeDocument(response: Response, signal?: AbortSignal) {
  const length = response.headers.get('content-length')
  if (!response.body || signal?.aborted || Number(length) > MAX_HOME_BYTES)
    return { body: response.body, ready: false }

  const buffer = new Uint8Array(MAX_HOME_BYTES)
  let offset = 0
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  const cancel = () => {
    void reader?.cancel().catch(() => {})
  }
  try {
    reader = response.body.getReader()
    signal?.addEventListener('abort', cancel, { once: true })
    while (true) {
      // oxlint-disable-next-line no-await-in-loop -- Read in order and switch to passthrough at the first over-limit chunk.
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.byteLength > MAX_HOME_BYTES)
        return { body: resumeBody(buffer.subarray(0, offset), value, reader), ready: false }
      buffer.set(value, offset)
      offset += value.byteLength
    }
    const body = buffer.subarray(0, offset)
    return {
      body,
      ready:
        !signal?.aborted &&
        (length === null || Number(length) === offset) &&
        completeHome(new TextDecoder().decode(body)),
    }
  } catch (err) {
    cancel()
    let replayed = 0
    return {
      body: new ReadableStream<Uint8Array>({
        // Let the nonce rewrite drain one batch per pull before the error can
        // discard queued output, even when the visitor reads slowly.
        pull(controller) {
          if (replayed === offset) return controller.error(err)
          const end = Math.min(replayed + REPLAY_BYTES, offset)
          controller.enqueue(buffer.subarray(replayed, end))
          replayed = end
        },
      }),
      ready: false,
    }
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}
