import { afterEach, describe, expect, it, vi } from 'vitest'
import { broadcastChange, subscribePreference, subscribeSettings } from '../cross-tab'

describe('preference storage events', () => {
  const key = 'theme'
  function write(newValue: string) {
    localStorage.setItem(key, newValue)
    return new StorageEvent('storage', { key, newValue })
  }

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.removeItem(key)
  })

  it.each(['light', 'dark'])('reads the latest choice when %s arrives first', first => {
    const apply = vi.fn<(value: string) => void>()
    const stop = subscribePreference(key, apply)
    const light = write('light')
    const dark = write('dark')
    localStorage.setItem(key, 'system')
    for (const event of first === 'light' ? [light, dark] : [dark, light]) {
      window.dispatchEvent(event)
    }
    stop()
    expect(apply.mock.calls).toStrictEqual([['system'], ['system']])
  })

  it('ignores both a superseded write and the removal event', () => {
    const apply = vi.fn<(value: string) => void>()
    const stop = subscribePreference(key, apply)
    const event = write('light')
    localStorage.removeItem(key)
    window.dispatchEvent(event)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }))
    stop()
    expect(apply).not.toHaveBeenCalled()
  })

  it('ignores the queued value when storage cannot be read', () => {
    const apply = vi.fn<(value: string) => void>()
    const stop = subscribePreference(key, apply)
    const event = write('light')
    vi.spyOn(localStorage, 'getItem').mockImplementationOnce(() => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    window.dispatchEvent(event)
    stop()
    expect(apply).not.toHaveBeenCalled()
  })
})

describe('settings channel', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends only invalidations and refreshes once per valid peer message without echoing', () => {
    const post = vi.fn<(message: unknown) => void>()
    const channel = new EventTarget()
    const close = vi.fn<() => void>()
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        postMessage = post
        close = close
        addEventListener(name: string, listener: EventListener) {
          channel.addEventListener(name, listener)
        }
      },
    )
    const refresh = vi.fn<() => void>()
    const stop = subscribeSettings(refresh)
    broadcastChange('auth')
    broadcastChange('settings')
    expect(post.mock.calls).toStrictEqual([
      [{ kind: 'auth', value: 'changed' }],
      [{ kind: 'settings', value: 'changed' }],
    ])
    function receive(data: unknown) {
      channel.dispatchEvent(new MessageEvent('message', { data }))
    }
    receive(null)
    receive({ kind: 'settings', value: 1 })
    receive({ kind: 'unknown', value: 'changed' })
    expect(refresh).not.toHaveBeenCalled()
    receive({ kind: 'settings', value: 'changed' })
    expect(refresh).toHaveBeenCalledTimes(1)
    receive({ kind: 'auth', value: 'changed' })
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(post).toHaveBeenCalledTimes(2)
    stop()
    expect(close).toHaveBeenCalledTimes(1)
  })
})
