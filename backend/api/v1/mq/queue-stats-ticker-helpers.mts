import type { PassThrough } from 'node:stream'

export function createQueueStatsTicker(
  loadFrame: () => Promise<string>,
  onError: (err: Error) => void,
) {
  const subscribers = new Set<PassThrough>()
  let interval: ReturnType<typeof setInterval> | undefined
  let inFlight = false

  async function tick() {
    if (inFlight) return
    inFlight = true
    try {
      const frame = await loadFrame()
      for (const stream of subscribers) {
        // A slow client can skip snapshots until its buffer drains.
        if (stream.writable && !stream.writableNeedDrain) stream.write(frame)
      }
    } catch (err) {
      onError(err instanceof Error ? err : new Error('Queue stats stream failed', { cause: err }))
    } finally {
      inFlight = false
    }
  }

  return function subscribe(stream: PassThrough) {
    subscribers.add(stream)
    interval ??= setInterval(tick, 2000)
    return () => {
      if (!subscribers.delete(stream) || subscribers.size > 0) return
      clearInterval(interval)
      interval = undefined
    }
  }
}
