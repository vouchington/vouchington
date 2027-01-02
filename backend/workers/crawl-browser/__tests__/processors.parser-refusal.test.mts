import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as browserCrawl from '@services/browser-crawl'
import { MAX_TEXT_BYTES } from '@services/browser-crawl'
import type { BrowserCrawlResult } from '@vouchington/browser-crawl'
import { createCrawler } from '@services/crawlers'
import { searchCrawlsForUrl } from '@services/crawls/search'
import { addUrl } from '@services/urls'
import { createUserReferralLink } from '@services/user-referral-program-links/create'
import {
  createReferralProgramFixture,
  createTestUser,
  getCrawlData,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { getReferralLinkLastCrawlId } from '@voucha/test-helpers/entities/referral-links'
import {
  deleteTestRobotsTxtCache,
  setTestRobotsTxtCache,
} from '@voucha/test-helpers/entities/dispatch'
import { processBrowserCrawl } from '../processors.mts'
import { logger } from '@ts-shared/utils/logger'

const hostnames: string[] = []

async function crawlPage(
  page: Pick<BrowserCrawlResult, 'html' | 'title' | 'contentLength'> &
    Partial<Pick<BrowserCrawlResult, 'statusCode' | 'hasContent' | 'text'>>,
) {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 16)
  const hostname = `browser-refusal-${suffix}.example.com`
  hostnames.push(hostname)
  await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
  const user = await createTestUser()
  const program = await createReferralProgramFixture({
    createdById: user.id,
    randomSuffix: suffix,
    hostname,
    pathname: '/ref/%',
  })
  const link = await createUserReferralLink(user, WEB_PROVENANCE, {
    user_id: user.id,
    referral_program_id: program.referralProgramId,
    url: `https://${hostname}/ref/${suffix}`,
  })
  const url = await addUrl(user.id, `https://${hostname}/crawl/${suffix}`)
  if (!url) throw new Error('Missing fixture URL')
  const crawler = await createCrawler(user, {
    hostname_id: url.hostname.id,
    crawler_type: 'automation',
  })
  const browser = vi.spyOn(browserCrawl, 'crawlWithBrowser').mockResolvedValue({
    statusCode: 200,
    hasContent: true,
    finalUrl: url.url,
    ...page,
  })
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  onTestFinished(() => {
    browser.mockRestore()
    warn.mockRestore()
  })

  await processBrowserCrawl(url, link.id, crawler)

  const lastCrawlId = await getReferralLinkLastCrawlId(link.id)
  const crawlId = lastCrawlId ?? (await searchCrawlsForUrl(url.id)).results[0]?.id
  if (!crawlId) throw new Error('No crawl was recorded')
  return { crawlId, lastCrawlId, crawl: await getCrawlData(url.id, crawlId), warn }
}

describe('browser crawl of HTML the parser refuses', () => {
  afterAll(() => deleteTestRobotsTxtCache(...hostnames))

  it('keeps the browser title and text, and logs, when the HTML nests past the parser limit', async () => {
    // The parser refuses more than 1,000 open elements.
    const depth = 1001
    const html = `<html><head><title>Deep page</title></head><body>${'<div>'.repeat(depth)}Deep text${'</div>'.repeat(depth)}</body></html>`

    const { crawlId, crawl, warn } = await crawlPage({
      html,
      title: 'Deep\0page',
      text: 'Deep\0text',
      contentLength: 9,
    })

    expect(crawl).toMatchObject({ title: 'Deep\uFFFDpage', markdown: 'Deep\uFFFDtext' })
    expect(warn).toHaveBeenCalledWith('Refused browser-crawled HTML', {
      event: 'browser_crawl_html_refused',
      crawl_id: crawlId,
      reason: 'parser_returned_nothing',
    })
  })

  it('saves the converted Markdown, not the browser text, when the HTML parses', async () => {
    const { crawl } = await crawlPage({
      html: '<html><head><title>Plain page</title></head><body><p>Body text</p></body></html>',
      title: 'Plain page',
      text: 'Menu Body text Footer',
      contentLength: 9,
    })

    expect(crawl).toMatchObject({ title: 'Plain page', markdown: 'Body text' })
  })

  it('saves a page the crawler rules empty as empty, without logging a refusal', async () => {
    // The default rules remove `nav`, which leaves this page with nothing parsed.
    const { crawl, warn } = await crawlPage({
      html: '<html><head></head><body><nav>Menu</nav></body></html>',
      title: '',
      text: 'Menu',
      contentLength: 4,
    })

    expect(crawl).toMatchObject({ title: null, markdown: '' })
    expect(warn).not.toHaveBeenCalledWith('Refused browser-crawled HTML', expect.anything())
  })

  it('saves a page that really is empty as empty, without logging a refusal', async () => {
    const { crawl, warn } = await crawlPage({
      html: '<html><head></head><body></body></html>',
      title: '',
      contentLength: 0,
    })

    expect(crawl).toMatchObject({ title: null, markdown: '' })
    expect(warn).not.toHaveBeenCalledWith('Refused browser-crawled HTML', expect.anything())
  })

  it('keeps the browser title when HTML is omitted for size', async () => {
    const { lastCrawlId, crawl, warn } = await crawlPage({
      html: undefined,
      title: 'Oversized\0page',
      contentLength: 100,
      statusCode: 200,
      hasContent: true,
    })

    expect(crawl).toMatchObject({
      response_status_code: 200,
      title: 'Oversized\uFFFDpage',
      markdown: '',
    })
    expect(lastCrawlId).toBeNull()
    expect(warn).not.toHaveBeenCalledWith('Refused browser-crawled HTML', expect.anything())
  })

  it('keeps the browser text when HTML is omitted for size', async () => {
    const { crawlId, lastCrawlId, crawl } = await crawlPage({
      html: undefined,
      title: 'Oversized page',
      text: 'Long\0article',
      contentLength: 100,
    })

    expect(crawl).toMatchObject({ title: 'Oversized page', markdown: 'Long\uFFFDarticle' })
    expect(lastCrawlId).toBe(crawlId)
  })

  it('cuts browser text over the byte limit that the page did not apply', async () => {
    const { crawl } = await crawlPage({
      html: undefined,
      title: '',
      text: 'a'.repeat(MAX_TEXT_BYTES + 1),
      contentLength: 100,
    })

    expect(crawl).toMatchObject({ markdown: 'a'.repeat(MAX_TEXT_BYTES) })
  })

  it('leaves title null when HTML is omitted and the browser title is empty', async () => {
    const { lastCrawlId, crawl, warn } = await crawlPage({
      html: undefined,
      title: '',
      contentLength: 0,
      statusCode: 204,
      hasContent: false,
    })

    expect(crawl).toMatchObject({
      response_status_code: 204,
      title: null,
      markdown: '',
    })
    expect(lastCrawlId).toBeNull()
    expect(warn).not.toHaveBeenCalledWith('Refused browser-crawled HTML', expect.anything())
  })
})
