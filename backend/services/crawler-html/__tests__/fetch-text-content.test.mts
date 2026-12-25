import * as http from '@modules/utils/http'
import { CrawlerResponseSizeExceededError } from '@modules/on-error/errors'
import { HttpResponseSizeError } from '@vouchington/sentry'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as responseFile from '../response-file.mts'
import CrawlerHtml from '../index.mts'

const fetched = (response: Response) => ({
  response,
  responseSignal: new AbortController().signal,
})

describe('fetchCrawlerHtml text and Markdown responses', () => {
  afterEach(() => vi.restoreAllMocks())

  it('decodes and normalizes text/markdown responses without returning htmlFile', async () => {
    const body = '\uFEFF  # Release notes\r\n\r\nHello\0world\rLine two  '
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(
        new Response(body, {
          status: 200,
          headers: { 'content-type': 'text/markdown; charset=utf-8' },
        }),
      ),
    )

    const result = await CrawlerHtml({ url: 'https://example.com/notes.md' }, {})

    expect(result.content).toEqual({
      content: '# Release notes\n\nHello\uFFFDworld\nLine two',
      meta: {},
      links: {},
    })
    expect(result.htmlFile).toBeUndefined()
    expect(result.embedMetadata).toBeUndefined()
  })

  it('decodes and normalizes text/plain responses without returning htmlFile', async () => {
    const body = '  Plain\0text\r\n<script>alert(1)</script>  '
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(
        new Response(body, {
          status: 200,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        }),
      ),
    )

    const result = await CrawlerHtml({ url: 'https://example.com/readme.txt' }, {})

    expect(result.content).toEqual({
      content: 'Plain\uFFFDtext\n<script>alert(1)</script>',
      meta: {},
      links: {},
    })
    expect(result.htmlFile).toBeUndefined()
  })

  it('decodes non-UTF-8 text responses using the declared charset', async () => {
    const cp1252Bytes = Buffer.from([0x93, ...Buffer.from('Hi'), 0x94])
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(
        new Response(cp1252Bytes, {
          status: 200,
          headers: { 'content-type': 'text/plain; charset=windows-1252' },
        }),
      ),
    )

    const result = await CrawlerHtml({ url: 'https://example.com/legacy.txt' }, {})

    expect(result.content?.content).toBe('“Hi”')
  })

  it('falls back to UTF-8 when a text response declares an unsupported charset', async () => {
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(
        new Response('# Résumé', {
          status: 200,
          headers: { 'content-type': 'text/markdown; charset=unsupported-charset' },
        }),
      ),
    )

    const result = await CrawlerHtml({ url: 'https://example.com/resume.md' }, {})

    expect(result.content?.content).toBe('# Résumé')
  })

  it.each(['text/markdown; charset=utf-8', 'text/plain; charset=utf-8'])(
    'enforces maxResponseSizeBytes on %s responses',
    async contentType => {
      vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
        fetched(
          new Response('12345', {
            status: 200,
            headers: { 'content-type': contentType },
          }),
        ),
      )

      const err = await CrawlerHtml(
        { url: 'https://example.com/large', maxResponseSizeBytes: 4 },
        {},
      ).catch((err_: unknown) => err_)

      expect(err).toBeInstanceOf(CrawlerResponseSizeExceededError)
      expect(err).toMatchObject({ status: 413, size: 5, maxSize: 4 })
      expect((err as CrawlerResponseSizeExceededError).cause).toBeInstanceOf(HttpResponseSizeError)
    },
  )

  it.each(['text/markdown; charset=utf-8', 'text/plain; charset=utf-8'])(
    'cancels error bodies for %s responses with 4xx status',
    async contentType => {
      const cancel = vi.fn<() => void>()
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Buffer.from('Not found'))
        },
        cancel,
      })
      vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
        fetched(new Response(stream, { status: 404, headers: { 'content-type': contentType } })),
      )

      const result = await CrawlerHtml({ url: 'https://example.com/missing' }, {})

      expect(result.response_status_code).toBe(404)
      expect(result.content).toBeUndefined()
      expect(cancel).toHaveBeenCalledOnce()
    },
  )

  it('skips responses with a malformed content-type header', async () => {
    const cancel = vi.fn<() => void>()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Buffer.from('ignored'))
      },
      cancel,
    })
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(new Response(stream, { status: 200, headers: { 'content-type': 'not-a-mime' } })),
    )

    const result = await CrawlerHtml({ url: 'https://example.com/bad-type' }, {})

    expect(result.content).toBeUndefined()
    expect(result.htmlFile).toBeUndefined()
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('cleans up the temp file and rethrows when content extraction fails', async () => {
    const cleanup = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    vi.spyOn(responseFile, 'writeResponseToTemporaryFile').mockResolvedValueOnce({
      filePath: '/var/tmp/nonexistent-crawler-html-test-file.html',
      byteLength: 10,
      cleanup,
    })
    vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce(
      fetched(
        new Response('<html><body>hi</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      ),
    )

    const err = await CrawlerHtml({ url: 'https://example.com/broken' }, {}).catch(
      (err_: unknown) => err_,
    )

    expect(cleanup).toHaveBeenCalledOnce()
    expect(err).toMatchObject({ cause: { code: 'ENOENT' } })
  })
})
