import { afterEach, describe, expect, it, vi } from 'vitest'
import { broadcastChange, subscribeSettings } from '../cross-tab'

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
