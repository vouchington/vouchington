import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { trackLandingPageClick, trackLandingPageVisit } from './landing-page-analytics'
import { trackRssFeedItemView, trackRssFeedView } from './rss-feed-analytics'

describe('analytics batches', () => {
  const send = vi.fn<typeof fetch>()

  beforeEach(() => {
    send.mockReset().mockResolvedValue(new Response())
    vi.stubGlobal('fetch', send)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('includes the click that flushed the batch and does not resend it', () => {
    trackRssFeedView('feed')
    trackRssFeedItemView('article')
    trackLandingPageVisit('page', { utm_source: 'social' })
    expect(send).not.toHaveBeenCalled()
    const button = document.createElement('button')
    document.body.append(button)
    button.onclick = () =>
      trackLandingPageClick('page', { landing_page_item_id: 'link', group_member_id: 'member' })
    button.click()
    button.remove()
    document.dispatchEvent(new KeyboardEvent('keydown'))
    expect(send).toHaveBeenCalledExactlyOnceWith('/api/v1/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      signal: expect.any(AbortSignal),
      body: JSON.stringify({
        events: [
          { type: 'page_view', page_kind: 'rss_feed', page_id: 'feed' },
          { type: 'page_view', page_kind: 'rss_feed_item', page_id: 'article' },
          { type: 'page_view', page_kind: 'landing_page', page_id: 'page', utm_source: 'social' },
          {
            type: 'click',
            page_kind: 'landing_page',
            page_id: 'page',
            target_kind: 'item',
            target_id: 'link',
            group_member_id: 'member',
          },
        ],
      }),
    })
  })

  it('flushes on middle click and ignores the context menu', () => {
    trackRssFeedItemView('article')
    document.dispatchEvent(new MouseEvent('auxclick', { button: 2 }))
    expect(send).not.toHaveBeenCalled()
    document.dispatchEvent(new MouseEvent('auxclick', { button: 1 }))
    expect(send.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({
        events: [{ type: 'page_view', page_kind: 'rss_feed_item', page_id: 'article' }],
      }),
    )
  })

  it('keeps the next batch independent after an offline send', async () => {
    send.mockRejectedValueOnce(new TypeError('Offline'))
    trackRssFeedView('offline')
    document.dispatchEvent(new KeyboardEvent('keydown'))
    await expect(send.mock.results[0]?.value).rejects.toThrow('Offline')
    trackRssFeedView('online')
    document.dispatchEvent(new KeyboardEvent('keydown'))
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({ events: [{ type: 'page_view', page_kind: 'rss_feed', page_id: 'online' }] }),
    )
  })

  it('coalesces clicks beyond eight flushes in order after a stalled fetch times out', async () => {
    const controller = new AbortController()
    const timeoutError = new DOMException('Request timed out', 'TimeoutError')
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(controller.signal)
    send.mockImplementationOnce(
      (_url, options) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = options!.signal!
          signal.addEventListener('abort', () => reject(timeoutError), { once: true })
        }),
    )
    const visit = (id: string) => {
      trackRssFeedView(id)
      document.dispatchEvent(new MouseEvent('click'))
    }
    visit('stalled')
    const ids = Array.from({ length: 10 }, (_, i) => String(i))
    for (const id of ids) visit(id)
    expect(timeout).toHaveBeenCalledExactlyOnceWith(10_000)
    expect(send).toHaveBeenCalledTimes(1)

    controller.abort(timeoutError)
    await expect(send.mock.results[0]?.value).rejects.toBe(timeoutError)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({
        events: ids.map(page_id => ({ type: 'page_view', page_kind: 'rss_feed', page_id })),
      }),
    )
  })

  it('splits a coalesced backlog at the event limit', async () => {
    const first = Promise.withResolvers<Response>()
    const second = Promise.withResolvers<Response>()
    send.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    trackRssFeedView('stalled')
    document.dispatchEvent(new KeyboardEvent('keydown'))
    for (let i = 0; i < 100; i++) trackRssFeedItemView(String(i))
    trackRssFeedView('last')
    document.dispatchEvent(new KeyboardEvent('keydown'))
    first.resolve(new Response())
    await first.promise
    expect(send.mock.calls[1]?.[1]?.body).toContain('"page_id":"99"')
    expect(send.mock.calls[1]?.[1]?.body).not.toContain('last')
    second.resolve(new Response())
    await second.promise
    expect(send.mock.calls[2]?.[1]?.body).toContain('last')
  })

  it('drops only events that exceed the pending byte budget and frees space on dispatch', async () => {
    const first = Promise.withResolvers<Response>()
    send.mockReturnValueOnce(first.promise)
    trackRssFeedView('stalled')
    document.dispatchEvent(new KeyboardEvent('keydown'))
    for (let i = 0; i < 9; i++) trackLandingPageVisit(String(i), { referrer: '🌍'.repeat(8000) })
    trackRssFeedView('fits')
    document.dispatchEvent(new KeyboardEvent('keydown'))
    const waiting = Array.from({ length: 8 }, () => Promise.withResolvers<Response>())
    for (const batch of waiting) send.mockReturnValueOnce(batch.promise)
    first.resolve(new Response())
    await first.promise
    for (const [index, batch] of waiting.entries()) {
      expect(send.mock.calls[index + 1]?.[1]?.body).toContain(`"page_id":"${index}"`)
      batch.resolve(new Response())
      await batch.promise
    }
    expect(send.mock.calls[8]?.[1]?.body).toContain('fits')
    expect(send).toHaveBeenCalledTimes(9)
  })

  it('flushes when hidden and ignores visible transitions', () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    trackRssFeedItemView('article')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(send).not.toHaveBeenCalled()
    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('sends only what fits when hidden and drains the rest after outstanding sends settle', async () => {
    const first = Promise.withResolvers<Response>()
    const second = Promise.withResolvers<Response>()
    send.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    for (const id of ['first', 'second', 'third']) {
      trackLandingPageVisit(id, { referrer: '🌍'.repeat(8000) })
      document.dispatchEvent(new KeyboardEvent('keydown'))
    }
    expect(send).toHaveBeenCalledTimes(1)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]?.[1]?.body).toContain('second')
    second.resolve(new Response())
    await second.promise
    expect(send).toHaveBeenCalledTimes(2)
    first.resolve(new Response())
    await first.promise
    expect(send.mock.calls[2]?.[1]?.body).toContain('third')
  })

  it('discards waiting batches if Global Privacy Control turns on before dispatch', async () => {
    const first = Promise.withResolvers<Response>()
    send.mockReturnValueOnce(first.promise)
    trackRssFeedView('first')
    document.dispatchEvent(new KeyboardEvent('keydown'))
    trackRssFeedView('waiting')
    document.dispatchEvent(new KeyboardEvent('keydown'))
    vi.stubGlobal('navigator', { globalPrivacyControl: true })
    first.resolve(new Response())
    await first.promise
    vi.stubGlobal('navigator', { globalPrivacyControl: false })
    document.dispatchEvent(new KeyboardEvent('keydown'))
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('respects Global Privacy Control', () => {
    vi.stubGlobal('navigator', { globalPrivacyControl: true })
    trackLandingPageVisit('page', {})
    trackRssFeedView('feed')
    vi.unstubAllGlobals()
    document.dispatchEvent(new KeyboardEvent('keydown'))
    expect(send).not.toHaveBeenCalled()
  })

  it('splits by encoded bytes and flushes the remainder on keydown', async () => {
    for (let i = 0; i < 50; i++) trackLandingPageVisit('page', { referrer: '🌍'.repeat(200) })
    expect(send).toHaveBeenCalledTimes(1)
    document.dispatchEvent(new KeyboardEvent('keydown'))
    expect(send).toHaveBeenCalledTimes(1)
    await send.mock.results[0]?.value
    expect(send).toHaveBeenCalledTimes(2)
    for (const [, options] of send.mock.calls) {
      if (typeof options?.body !== 'string') throw new Error('Expected a JSON batch')
      expect(new TextEncoder().encode(options.body).byteLength).toBeLessThanOrEqual(32 * 1024)
    }
  })
})
