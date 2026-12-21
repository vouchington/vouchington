import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SNAPSHOT_STREAM_REATTACH_BASE_MS,
  SNAPSHOT_STREAM_REATTACH_MAX_MS,
  useSnapshotStream,
} from './use-snapshot-stream'

type Listener = (event: MessageEvent) => void

class MockEventSource {
  static readonly CLOSED = 2
  static instances: MockEventSource[] = []
  readyState = 0
  closed = false
  onerror: (() => void) | null = null
  readonly listeners = new Set<Listener>()

  readonly url: string

  constructor(url: string) {
    this.url = url
    MockEventSource.instances.push(this)
  }

  addEventListener(_type: string, fn: Listener) {
    this.listeners.add(fn)
  }

  close() {
    this.closed = true
  }

  emit(data: string) {
    this.listeners.forEach(fn => fn(new MessageEvent('snapshot', { data })))
  }

  fail(readyState: number) {
    this.readyState = readyState
    this.onerror?.()
  }
}

function setup() {
  const onSnapshot = vi.fn<(event: MessageEvent) => void>()
  const hook = renderHook(() => useSnapshotStream({ url: '/stream', onSnapshot }))
  return { onSnapshot, ...hook }
}

describe('useSnapshotStream', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    MockEventSource.instances = []
    vi.stubGlobal('EventSource', MockEventSource)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('leaves a source that is still reconnecting to native EventSource', () => {
    const { result } = setup()
    const first = MockEventSource.instances[0]!

    act(() => first.fail(0))
    vi.advanceTimersByTime(SNAPSHOT_STREAM_REATTACH_MAX_MS)

    expect(MockEventSource.instances).toHaveLength(1)
    expect(first.closed).toBe(false)
    expect(result.current).toBe(true)
  })

  it('replaces a permanently closed source after backoff', () => {
    const { result } = setup()
    const first = MockEventSource.instances[0]!

    act(() => first.fail(MockEventSource.CLOSED))
    expect(result.current).toBe(true)
    act(() => first.fail(MockEventSource.CLOSED))
    expect(result.current).toBe(true)
    vi.advanceTimersByTime(SNAPSHOT_STREAM_REATTACH_BASE_MS - 1)
    expect(MockEventSource.instances).toHaveLength(1)

    act(() => {
      vi.advanceTimersByTime(1)
    })

    expect(first.closed).toBe(true)
    expect(MockEventSource.instances).toHaveLength(2)
    expect(MockEventSource.instances[1]!.url).toBe('/stream')
  })

  it('backs off while replacements keep closing, capped, and resets on a snapshot', () => {
    setup()
    const delays = [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]
    expect(delays.at(-1)).toBe(SNAPSHOT_STREAM_REATTACH_MAX_MS)
    for (const [index, delay] of delays.entries()) {
      const source = MockEventSource.instances.at(-1)!
      act(() => source.fail(MockEventSource.CLOSED))
      act(() => {
        vi.advanceTimersByTime(delay - 1)
      })
      expect(MockEventSource.instances).toHaveLength(index + 1)
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(MockEventSource.instances).toHaveLength(index + 2)
    }

    act(() => MockEventSource.instances.at(-1)!.emit('{}'))
    const count = MockEventSource.instances.length
    act(() => MockEventSource.instances.at(-1)!.fail(MockEventSource.CLOSED))
    act(() => {
      vi.advanceTimersByTime(SNAPSHOT_STREAM_REATTACH_BASE_MS)
    })

    expect(MockEventSource.instances).toHaveLength(count + 1)
  })

  it('clears the disconnected state when a snapshot arrives', () => {
    const { result, onSnapshot } = setup()
    const source = MockEventSource.instances[0]!
    act(() => source.fail(0))
    expect(result.current).toBe(true)
    act(() => source.emit('{"ok":true}'))
    expect(onSnapshot).toHaveBeenCalledTimes(1)
    expect(result.current).toBe(false)
  })

  it('cancels the pending reattach and closes the source on unmount', () => {
    const { unmount } = setup()
    const first = MockEventSource.instances[0]!
    act(() => first.fail(MockEventSource.CLOSED))

    unmount()
    vi.advanceTimersByTime(SNAPSHOT_STREAM_REATTACH_MAX_MS)

    expect(MockEventSource.instances).toHaveLength(1)
    expect(first.closed).toBe(true)
  })

  it('unmounts cleanly with no pending reattach', () => {
    const { unmount } = setup()
    unmount()
    expect(MockEventSource.instances[0]!.closed).toBe(true)
  })
})
