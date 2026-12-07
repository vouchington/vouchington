import * as http from '@modules/utils/http'
import { CrawlerTimeoutError } from '@modules/on-error/errors'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CrawlerHtml from '../index.mts'

const fetched = (
  response: Response,
  responseSignal: AbortSignal = new AbortController().signal,
) => ({
  response,
  responseSignal,
})

describe('HTML crawler response body lifecycle', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([301, 302, 303, 307, 308])(
    'returns redirect %i metadata without waiting for its stalled HTML body',
    async status => {
      const cancel = vi.fn<() => void>()
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Buffer.from('<html>Redirecting'))
        },
        cancel,
      })
      vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
        fetched(
          new Response(body, {
            status,
            headers: { 'content-type': 'text/html', location: '/destination' },
          }),
        ),
      )

      const result = await CrawlerHtml(
        { url: 'https://example.com/source', responseTimeoutMs: 100 },
        {},
      )

      expect(result.response_status_code).toBe(status)
      expect(result.response_headers.location).toBe('/destination')
      expect(result.content).toBeUndefined()
      expect(result.htmlFile).toBeUndefined()
      expect(cancel).toHaveBeenCalledOnce()
      expect(body.locked).toBe(false)
    },
  )

  it('still bounds a successful HTML response whose body stalls after headers', async () => {
    const cancel = vi.fn<() => void>()
    let pulls = 0
    const stalled = Promise.withResolvers<void>()
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1
        if (pulls === 1) {
          controller.enqueue(Buffer.from('<html><body><p>Incomplete'))
          return undefined
        }
        // Second pull: the first chunk was consumed and the stream is waiting on more bytes.
        stalled.resolve()
        return new Promise<void>(() => {})
      },
      cancel,
    })
    const deadline = new AbortController()
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(new Response(body, { headers: { 'content-type': 'text/html' } }), deadline.signal),
    )

    const outcome = CrawlerHtml({ url: 'https://example.com/', responseTimeoutMs: 100 }, {}).catch(
      (err: unknown) => err,
    )
    await stalled.promise
    expect(deadline.signal.aborted).toBe(false)
    deadline.abort(new DOMException('deadline', 'TimeoutError'))

    const error = await outcome
    expect(error).toBeInstanceOf(CrawlerTimeoutError)
    expect(error).toMatchObject({ status: 504, responseStatus: 200 })
    expect(cancel).toHaveBeenCalledOnce()
    expect(body.locked).toBe(false)
  })

  it.each([400, 403, 404, 410])(
    'cancels an ignored %i HTML body without waiting for it to finish',
    async status => {
      const cancel = vi.fn<() => void>()
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Buffer.from('<html><head><title>Error</title></head><body>Stalled'))
        },
        cancel,
      })
      vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
        fetched(
          new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } }),
          AbortSignal.timeout(100),
        ),
      )

      const result = await CrawlerHtml(
        { url: 'https://example.com/missing', responseTimeoutMs: 100 },
        {},
      )

      expect(result.response_status_code).toBe(status)
      expect(result.content).toBeUndefined()
      expect(result.htmlFile).toBeUndefined()
      expect(cancel).toHaveBeenCalledOnce()
      expect(body.locked).toBe(false)
    },
  )

  it('discards 404 HTML error pages without extracting content or canonical links', async () => {
    const cancel = vi.fn<() => void>()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          Buffer.from(
            '<html><head><title>Not Found</title><link rel="canonical" href="https://example.com/"></head><body><h1>404</h1></body></html>',
          ),
        )
        controller.close()
      },
      cancel,
    })
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(new Response(body, { status: 404, headers: { 'content-type': 'text/html' } })),
    )

    const result = await CrawlerHtml(
      { url: 'https://example.com/gone', skipEmbedResolution: true },
      {},
    )
    try {
      expect(result.response_status_code).toBe(404)
      expect(result.content).toBeUndefined()
      expect(result.htmlFile).toBeUndefined()
      expect(cancel).toHaveBeenCalledOnce()
      expect(body.locked).toBe(false)
    } finally {
      await result.htmlFile?.cleanup()
    }
  })

  it('preserves HTML processing when a redirect has no Location', async () => {
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(
        new Response('<html><head><title>Missing Location</title></head></html>', {
          status: 302,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    )

    const result = await CrawlerHtml({ url: 'https://example.com/', skipEmbedResolution: true }, {})
    try {
      expect(result.content?.title).toBe('Missing Location')
      expect(result.htmlFile?.byteLength).toBeGreaterThan(0)
    } finally {
      await result.htmlFile?.cleanup()
    }
  })

  it.each([429, 503])('cancels an ignored %i body before rejecting', async status => {
    const cancel = vi.fn<() => void>()
    const body = new ReadableStream<Uint8Array>({ cancel })
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(new Response(body, { status })),
    )

    await expect(CrawlerHtml({ url: 'https://example.com/' }, {})).rejects.toMatchObject({
      status,
      cause: { status },
    })
    expect(cancel).toHaveBeenCalledOnce()
    expect(body.locked).toBe(false)
  })
})
