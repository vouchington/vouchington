import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { startUnreadPoll } from './unread-poll'

const worker = new EventTarget()
const userId = 'poll-viewer'
const receive = vi.fn<(count: number, capped: boolean) => void>()
const refresh = vi.fn<(signal: AbortSignal) => Promise<void>>()
const options = { userId, receive, refresh }
function start(intervalSeconds = 60) {
  const poll = startUnreadPoll({ ...options, intervalSeconds: () => intervalSeconds })
  onTestFinished(poll.stop)
}

describe('unread poll', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { serviceWorker: worker })
    refresh.mockReset().mockResolvedValue(undefined)
    receive.mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('waits for settlement and enforces the floor without Web Locks', async () => {
    const pending = Promise.withResolvers<void>()
    refresh.mockReturnValueOnce(pending.promise)
    start(1)
    await vi.advanceTimersByTimeAsync(90000)
    expect(refresh).toHaveBeenCalledTimes(1)
    pending.resolve()
    await vi.advanceTimersByTimeAsync(29999)
    expect(refresh).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('only refreshes while visible and aborts when the viewer leaves', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    start()
    await vi.advanceTimersByTimeAsync(120000)
    expect(refresh).not.toHaveBeenCalled()
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(refresh).toHaveBeenCalledTimes(1)
    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(refresh.mock.calls[0]?.[0].aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(120000)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('accepts push counts only for this viewer and backs off until disabled', async () => {
    start()
    const send = (data: object) => worker.dispatchEvent(new MessageEvent('message', { data }))
    send({ type: 'voucha:push-enabled', enabled: true })
    send({ type: 'voucha:unread', userId: 'other', count: 1, capped: false })
    send({ type: 'voucha:unread', userId, count: 99, capped: true })
    expect(receive).toHaveBeenCalledExactlyOnceWith(99, true)
    await vi.advanceTimersByTimeAsync(299999)
    expect(refresh).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(refresh).toHaveBeenCalledTimes(2)
    send({ type: 'voucha:push-enabled', enabled: false })
    await vi.advanceTimersByTimeAsync(60000)
    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it('waits for leadership while receiving counts from the other tab', async () => {
    const lock = Promise.withResolvers<void>()
    const request = async (_name: string, _options: LockOptions, lead: () => Promise<void>) => {
      await lock.promise
      await lead()
    }
    vi.stubGlobal('navigator', { locks: { request } })
    const channel = new EventTarget()
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        addEventListener(name: string, listener: EventListener) {
          channel.addEventListener(name, listener)
        }
        postMessage = vi.fn<() => void>()
        close = vi.fn<() => void>()
      },
    )
    start()
    channel.dispatchEvent(new MessageEvent('message', { data: { count: 15, capped: false } }))
    expect(receive).toHaveBeenCalledWith(15, false)
    await vi.advanceTimersByTimeAsync(120000)
    expect(refresh).not.toHaveBeenCalled()
    lock.resolve()
    await vi.advanceTimersByTimeAsync(60000)
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})
