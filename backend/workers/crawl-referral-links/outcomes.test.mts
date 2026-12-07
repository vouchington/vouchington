import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createReferralProgramFixture,
  createTestReferralProgramLink,
  createTestUser,
} from '@voucha/test-helpers'
import {
  getReferralLinkCrawlStatus,
  getReferralLinkLastCrawlId,
} from '@voucha/test-helpers/entities/referral-links'
import { addUrl } from '@services/urls/upsert'
import { createCrawler } from '@services/crawlers'
import { createCrawl } from '@services/crawls/create'
import type { CrawlBasic } from '@services/crawls/types'
import { handleCrawlReferralLinkResult } from './processors/outcomes.mts'

describe('handleCrawlReferralLinkResult 4xx outcomes', () => {
  it.each([404, 410])(
    'deactivates referral links on returned %i crawls without advancing last_crawl_id',
    async status => {
      const { linkId, url, crawler } = await createFetchReferralLinkFixture(`returned-${status}`)
      const priorCrawl = await createCrawl(url.id, crawler.id, {})
      await handleCrawlReferralLinkResult(
        linkId,
        url.id,
        crawler.id,
        makeCrawlBasic({
          id: priorCrawl.id,
          urlId: url.id,
          crawlerId: crawler.id,
          markdown: 'Initial healthy referral landing page with enough prose content.',
          title: 'Healthy referral',
        }),
      )
      const errorCrawl = await createCrawl(url.id, crawler.id, {})

      await handleCrawlReferralLinkResult(
        linkId,
        url.id,
        crawler.id,
        makeCrawlBasic({
          id: errorCrawl.id,
          urlId: url.id,
          crawlerId: crawler.id,
          responseStatusCode: status,
          markdown: '',
          title: null,
        }),
      )

      const statusAfter = await getReferralLinkCrawlStatus(linkId)
      expect(statusAfter.activated_at).toBeNull()
      expect(statusAfter.deactivated_at).toBeTruthy()
      await expect(getReferralLinkLastCrawlId(linkId)).resolves.toBe(priorCrawl.id)
    },
  )

  it('counts other returned 4xx crawls as health failures instead of successes', async () => {
    const { linkId, url, crawler } = await createFetchReferralLinkFixture('returned-403')
    const forbiddenCrawl = await createCrawl(url.id, crawler.id, {})

    await handleCrawlReferralLinkResult(
      linkId,
      url.id,
      crawler.id,
      makeCrawlBasic({
        id: forbiddenCrawl.id,
        urlId: url.id,
        crawlerId: crawler.id,
        responseStatusCode: 403,
        markdown: '',
        title: null,
      }),
    )

    const statusAfter = await getReferralLinkCrawlStatus(linkId)
    expect(statusAfter.consecutive_crawl_failures).toBe(1)
    expect(statusAfter.last_crawl_failure_at).toBeTruthy()
    expect(statusAfter.last_crawl_success_at).toBeNull()
    expect(statusAfter.activated_at).toBeTruthy()
    expect(statusAfter.deactivated_at).toBeNull()
    await expect(getReferralLinkLastCrawlId(linkId)).resolves.toBeNull()
  })
})

async function createFetchReferralLinkFixture(label: string) {
  const user = await createTestUser()
  if (!user) throw new Error('Failed to create test user')
  const suffix = `${label.replaceAll('-', '')}${randomUUID().replaceAll('-', '').slice(0, 16)}`
  const hostname = `crawl-referral-${suffix}.example.com`
  const fixture = await createReferralProgramFixture({
    createdById: user.id,
    randomSuffix: suffix,
    hostname,
  })
  const url = await addUrl(user.id, `https://${hostname}/ref/${suffix}`)
  if (!url) throw new Error('Failed to create referral URL')
  const crawler = await createCrawler(null, {
    hostname_id: url.hostname.id,
    referral_program_id: fixture.referralProgramId,
    crawler_type: 'fetch',
    priority: 10,
  })
  const linkId = await createTestReferralProgramLink({
    userId: user.id,
    referralProgramId: fixture.referralProgramId,
    url: url.url,
    label: 'Integration referral link',
  })
  return { linkId, url, crawler }
}

function makeCrawlBasic(data: {
  id: string
  urlId: string
  crawlerId: string
  responseStatusCode?: number
  markdown: string
  title: string | null
}): CrawlBasic {
  return {
    __entity_type: 'crawl',
    id: data.id,
    url_id: data.urlId,
    created_at: new Date(),
    hostname_crawler_configuration_id: data.crawlerId,
    last_modified_at: null,
    etag: null,
    html_sha256: null,
    html_snapshot_uploaded_at: null,
    request_headers: {},
    response_headers: {},
    response_status_code: data.responseStatusCode ?? 200,
    redirect_url_id: null,
    network_error: null,
    completed_at: new Date(),
    has_pending_embeddings: false,
    embeddings_generated_at: null,
    markdown: data.markdown,
    title: data.title,
    links: {},
    meta_tags: {},
    embed_metadata: null,
    embed_oembed_url: null,
    embed_oembed_resolved_at: null,
    language: null,
  }
}
