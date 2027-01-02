import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as http from '@modules/utils/http'
import { CrawlerResponseSizeExceededError } from '@modules/on-error/errors'
import { createCrawler } from '@services/crawlers'
import { addUrl } from '@services/urls/upsert'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import { createTestUser } from '@voucha/test-helpers'
import { getCrawlChunks } from '@voucha/test-helpers/entities/crawl-chunks'
import type { PrivateUser } from '@services/users/types'
import { crawlUrl } from '../crawl-url.mts'
import type { CrawlUrlOptions } from '../crawl-url/types.mts'
import { searchCrawlsForUrl } from '../search.mts'
import { logger } from '@ts-shared/utils/logger'

let user: PrivateUser

async function prepareCrawlFixture(
  body: string,
  contentType: string,
  extraHeaders: Record<string, string> = {},
) {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 16)
  const hostname = `crawl-refusal-${suffix}.example.com`
  const url = await addUrl(user.id, `https://${hostname}/page`)
  if (!url) throw new Error('Missing fixture URL')
  await createCrawler(user, { hostname_id: url.hostname.id, crawler_type: 'fetch' })
  await updateUrlHostname(url.hostname.id, { is_crawlable: true })

  const fetchSpy = vi.spyOn(http, 'fetchWithTimeout').mockResolvedValueOnce({
    response: new Response(body, {
      status: 200,
      headers: { 'content-type': contentType, ...extraHeaders },
    }),
    responseSignal: new AbortController().signal,
  })
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  onTestFinished(() => {
    fetchSpy.mockRestore()
    warn.mockRestore()
  })

  const run = (options?: Partial<CrawlUrlOptions>) =>
    crawlUrl(url.id, 0, new Set(), {
      ...options,
      dependencies: {
        isUrlCrawlable: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
        resolveSafeCrawlerAddresses: vi
          .fn<() => Promise<Array<{ address: string; family: 4 }>>>()
          .mockResolvedValue([{ address: '93.184.216.34', family: 4 }]),
        ...options?.dependencies,
      },
    })

  return { url, warn, run }
}

async function crawlResponse(
  body: string,
  contentType: string,
  extraHeaders: Record<string, string> = {},
  options?: Partial<CrawlUrlOptions>,
) {
  const fixture = await prepareCrawlFixture(body, contentType, extraHeaders)
  const crawl = await fixture.run(options)
  if (!crawl) throw new Error('Expected crawl record')
  return { url: fixture.url, crawl, warn: fixture.warn }
}

describe('non-browser crawl parser refusal and text responses', () => {
  beforeAll(async () => {
    user = await createTestUser()
  })

  it('logs crawl_html_refused with the crawl id when HTML nests past the parser limit', async () => {
    const depth = 1001
    const html = `<html><head><title>Deep page</title></head><body>${'<div>'.repeat(depth)}Deep text${'</div>'.repeat(depth)}</body></html>`

    const { crawl, warn } = await crawlResponse(html, 'text/html; charset=utf-8')

    expect(crawl).toMatchObject({ title: null, markdown: '' })
    expect(warn).toHaveBeenCalledWith('Refused crawled HTML', {
      event: 'crawl_html_refused',
      crawl_id: crawl.id,
      reason: 'parser_returned_nothing',
    })
  })

  it('does not log a refusal for an empty HTML response', async () => {
    const { crawl, warn } = await crawlResponse('', 'text/html; charset=utf-8')

    expect(crawl).toMatchObject({ title: null, markdown: '' })
    expect(warn).not.toHaveBeenCalledWith('Refused crawled HTML', expect.anything())
  })

  it('does not log a refusal for normal HTML', async () => {
    const { crawl, warn } = await crawlResponse(
      '<html><head><title>Normal page</title></head><body><p>Hello world</p></body></html>',
      'text/html; charset=utf-8',
    )

    expect(crawl.title).toBe('Normal page')
    expect(crawl.markdown).toContain('Hello world')
    expect(warn).not.toHaveBeenCalledWith('Refused crawled HTML', expect.anything())
  })

  it('skips unsupported non-HTML/non-text responses without logging a refusal', async () => {
    const { crawl, warn } = await crawlResponse('{"ok":true}', 'application/json')

    expect(crawl).toMatchObject({ title: null, markdown: '' })
    expect(warn).not.toHaveBeenCalledWith('Refused crawled HTML', expect.anything())
  })

  it('saves text/markdown responses as cleaned Markdown with chunks and no HTML snapshot', async () => {
    const { url, crawl, warn } = await crawlResponse(
      '# Release notes\r\n\r\nHello\0world',
      'text/markdown; charset=utf-8',
    )

    expect(crawl).toMatchObject({
      title: null,
      markdown: '# Release notes\n\nHello\uFFFDworld',
      html_sha256: null,
    })
    expect((await getCrawlChunks(url.id, crawl.id)).length).toBeGreaterThan(0)
    expect(warn).not.toHaveBeenCalledWith('Refused crawled HTML', expect.anything())
  })

  it('saves text/plain responses as cleaned Markdown with no HTML snapshot', async () => {
    const { crawl, warn } = await crawlResponse('Plain text\0entry', 'text/plain; charset=utf-8')

    expect(crawl).toMatchObject({
      title: null,
      markdown: 'Plain text\uFFFDentry',
      html_sha256: null,
    })
    expect(warn).not.toHaveBeenCalledWith('Refused crawled HTML', expect.anything())
  })

  it('stores empty markdown and no chunks when text/markdown has X-Robots-Tag: noindex', async () => {
    const { url, crawl, warn } = await crawlResponse(
      '# Private notes\n\nDo not index',
      'text/markdown; charset=utf-8',
      { 'x-robots-tag': 'noindex' },
    )

    expect(crawl).toMatchObject({ title: null, markdown: '', html_sha256: null })
    expect(await getCrawlChunks(url.id, crawl.id)).toHaveLength(0)
    expect(warn).not.toHaveBeenCalledWith('Refused crawled HTML', expect.anything())
  })

  it.each(['text/markdown; charset=utf-8', 'text/plain; charset=utf-8'])(
    'rejects and records 413 when %s exceeds maxResponseSizeBytes',
    async contentType => {
      const fixture = await prepareCrawlFixture('123456', contentType)

      await expect(fixture.run({ maxResponseSizeBytes: 5 })).rejects.toBeInstanceOf(
        CrawlerResponseSizeExceededError,
      )
      const { results } = await searchCrawlsForUrl(fixture.url.id)
      expect(results).toHaveLength(1)
      expect(results[0]).toMatchObject({ response_status_code: 413, markdown: '' })
    },
  )
})
