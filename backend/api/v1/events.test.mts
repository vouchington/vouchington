import { allTabBatch } from '../../../ts-shared/test-helpers/article-click.mts'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { flushTestAnalytics } from '@voucha/test-helpers/data-stores/analytics/flush'
import {
  readAnalyticsRows,
  queryTestAnalyticsWebClicks,
  queryTestAnalyticsWebPageViewsByKindAndPage,
} from '@voucha/test-helpers/data-stores/analytics/queries'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { v7 } from 'uuid'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestTopic,
  createTestUserDirect,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { getUserTopicsCollectionPage } from '@services/entity-fetch'
import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { searchRecentlyViewed } from '@services/recently-viewed'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'

async function sessionRequest(sid: string, uid?: string) {
  const { deviceToken, sessionToken } = await createDeviceAndSessionTokens({ did: v7(), sid, uid })
  const request = createRequest()
  request.set('Cookie', `dt=${deviceToken.token}; st=${sessionToken.token}`)
  request.set('Sec-Fetch-Site', 'same-origin')
  return request
}

describe('POST /api/v1/events', () => {
  beforeAll(async () => {
    const directory = await mkdtemp(join(tmpdir(), 'events-api-'))
    vi.stubEnv('ANALYTICS_LOCAL_DIR', directory)
    vi.stubEnv('ANALYTICS_BACKEND', 'local')
    return async () => {
      vi.unstubAllEnvs()
      await rm(directory, { recursive: true })
    }
  })

  it('stores impressions with and without a list ID around an invalid position', async () => {
    const sid = v7()
    const { id: uid } = await createTestUserDirect()
    const request = await sessionRequest(sid, uid)
    const news = { list_kind: 'news', item_kind: 'rss_feed_item', item_id: v7(), position: 0 }
    const post = {
      list_kind: 'community_posts',
      list_id: v7(),
      item_kind: 'post',
      item_id: v7(),
      position: 25,
    }
    const events = [
      { type: 'impression', ...news },
      { type: 'impression', ...news, position: -1 },
      { type: 'impression', ...post },
    ]
    await request.post('/api/v1/events').send({ events }).expect(200, { accepted: 2, rejected: 1 })
    await flushTestAnalytics()
    const rows = await readAnalyticsRows('web_impression', { session_id: sid })
    expect(rows).toMatchObject([
      { ...news, user_id: uid },
      { ...post, user_id: uid },
    ])
    expect(rows[0]).not.toHaveProperty('list_id')
  })

  it('stores interactions independently of malformed siblings', async () => {
    const sid = v7()
    const { id: uid } = await createTestUserDirect()
    const request = await sessionRequest(sid, uid)
    const target = { target_kind: 'rss_feed_item', target_id: v7() }
    const search = { type: 'search', search_kind: 'news', search_text: '😀'.repeat(500) }
    const filter = {
      type: 'filter',
      search_kind: 'news',
      filter_name: 'hacker_news',
      filter_value: '1',
    }
    const valid = [
      { type: 'open', ...target },
      { type: 'close', method: 'key', ...target },
      { type: 'play', target_kind: 'post', target_id: v7() },
      search,
      filter,
    ]
    const events = [
      valid[0],
      { ...search, method: 'key' },
      ...valid.slice(1),
      { ...filter, filter_value: 'x'.repeat(501) },
      { ...search, search_text: 'x'.repeat(501) },
      { type: 'play', ...target, method: 'click' },
      { type: 'close', ...target },
    ]
    await request.post('/api/v1/events').send({ events }).expect(200, { accepted: 5, rejected: 5 })
    await flushTestAnalytics()
    expect(await readAnalyticsRows('web_interaction', { session_id: sid })).toMatchObject(
      valid.map(({ type, ...fields }) => ({ ...fields, interaction: type, user_id: uid })),
    )
  })

  it('accepts the All tab batch without a target ID and stores only the RSS item as identity of the link', async () => {
    const sid = v7()
    const request = await sessionRequest(sid)
    await request.post('/api/v1/events').send(allTabBatch).expect(200, { accepted: 1, rejected: 0 })
    await flushTestAnalytics()
    const rows = await readAnalyticsRows('web_click', { session_id: sid })
    expect(rows).toMatchObject([
      {
        page_kind: 'rss_feed_item',
        page_id: allTabBatch.events[0].page_id,
        target_kind: 'article_url',
      },
    ])
    expect(rows[0]).not.toHaveProperty('target_id')
  })

  it('records every valid view past six and rejects only malformed siblings', async () => {
    const sid = v7()
    const user = await createTestUserDirect()
    const request = await sessionRequest(sid, user!.id)
    const views = Array.from({ length: 7 }, () => ({
      type: 'page_view',
      page_kind: 'rss_feed_item',
      page_id: v7(),
    }))
    const landing = { type: 'page_view', page_kind: 'landing_page', page_id: v7() }
    const click = { ...landing, type: 'click', target_kind: 'item', target_id: v7() }
    const article = {
      type: 'click',
      page_kind: 'rss_feed_item',
      page_id: v7(),
      target_kind: 'article_url',
    }
    const hn = {
      ...article,
      page_kind: 'post',
      target_kind: 'hacker_news',
      page_id: v7(),
      target_id: '12345',
    }
    const source = {
      ...article,
      page_kind: 'post',
      page_id: hn.page_id,
      target_kind: 'rss_feed_item',
      target_id: article.page_id,
    }
    const events = [
      source,
      article,
      { ...article, target_id: v7() },
      { ...hn, target_id: undefined },
      { ...source, target_id: undefined },
      { ...click, target_id: undefined },
      { ...article, group_member_id: v7() },
      { ...article, page_kind: 'post' },
      { ...hn, target_id: 'invalid' },
      hn,
      null,
      ...views,
      { ...landing, page_id: 'invalid' },
      { ...landing, unexpected: true },
      { ...landing, utm_source: 'x'.repeat(256) },
      { ...click, target_kind: 'unknown' },
      landing,
      click,
    ]
    await request
      .post('/api/v1/events')
      .send({ events })
      .expect(200, { accepted: 12, rejected: 12 })
    await flushTestAnalytics()
    const identity = { session_id: sid, user_id: user!.id }
    expect(
      await queryTestAnalyticsWebPageViewsByKindAndPage('landing_page', landing.page_id),
    ).toMatchObject([identity])
    for (const { type: _type, ...fields } of [article, hn, source]) {
      expect(
        await readAnalyticsRows('web_click', {
          page_id: fields.page_id,
          target_kind: fields.target_kind,
        }),
      ).toMatchObject([{ ...identity, ...fields }])
    }
    expect(await queryTestAnalyticsWebClicks('landing_page', click.target_id)).toMatchObject([
      { ...identity, page_id: landing.page_id, target_kind: 'item' },
    ])
    expect(await searchRecentlyViewed('rss_feed_item', null, user!.id)).toEqual(
      expect.arrayContaining(views.map(view => view.page_id)),
    )
    expect(await searchRecentlyViewed('landing_page', sid, null)).toContain(landing.page_id)
  })

  it('feeds viewed topics and the viewed-post input to topic recommendations', async () => {
    const sid = v7()
    const user = await createTestUserDirect()
    const request = await sessionRequest(sid, user!.id)
    const topic = await createTestTopic()
    const events = [
      { type: 'page_view', page_kind: 'topic', page_id: topic.id },
      { type: 'page_view', page_kind: 'post', page_id: v7() },
      { type: 'page_view', page_kind: 'user', page_id: v7() },
    ] as const
    await request.post('/api/v1/events').send({ events }).expect(200, { accepted: 3, rejected: 0 })
    const viewed = await getUserTopicsCollectionPage(user!.id, 'viewed')
    expect(viewed.results.map(row => row.id)).toEqual([topic.id])
    await flushTestAnalytics()
    for (const { page_kind, page_id } of events) {
      expect(await searchRecentlyViewed(page_kind, null, user!.id)).toEqual([page_id])
      expect(await searchRecentlyViewed(page_kind, sid, null)).toEqual([page_id])
      expect(await queryTestAnalyticsWebPageViewsByKindAndPage(page_kind, page_id)).toMatchObject([
        { session_id: sid, user_id: user!.id },
      ])
    }
  })

  it.each([
    { client: 'web', platform: 'web', app_version: 'a1b2c3d' },
    { client: 'swift', platform: 'ios', app_version: '1.4.0' },
    { client: 'swift', platform: 'android', app_version: '1.4.0' },
  ])('stores the $platform client on every kind of event', async expected => {
    const sid = v7()
    const request = await sessionRequest(sid)
    request.setClientInfo({
      'x-voucha-client': expected.client,
      'x-voucha-platform': expected.platform,
      'x-voucha-app-version': expected.app_version,
    })
    const page = { page_kind: 'rss_feed_item', page_id: v7() }
    const events = [
      { type: 'page_view', ...page },
      { type: 'click', ...page, target_kind: 'article_url' },
      { type: 'open', target_kind: 'rss_feed_item', target_id: page.page_id },
      {
        type: 'impression',
        list_kind: 'news',
        item_kind: 'rss_feed_item',
        item_id: page.page_id,
        position: 0,
      },
    ]
    await request.post('/api/v1/events').send({ events }).expect(200, { accepted: 4, rejected: 0 })
    await flushTestAnalytics()
    for (const table of [
      'web_page_view',
      'web_click',
      'web_interaction',
      'web_impression',
    ] as const) {
      expect(await readAnalyticsRows(table, { session_id: sid })).toMatchObject([expected])
    }
  })

  it('honors GPC for the whole batch', async () => {
    const sid = v7()
    const request = await sessionRequest(sid)
    const events = [{ type: 'page_view', page_kind: 'rss_feed', page_id: v7() }]
    await request
      .post('/api/v1/events')
      .set('Sec-GPC', '1')
      .send({ events })
      .expect(200, { accepted: 0, rejected: 1 })
    await flushTestAnalytics()
    expect(
      await queryTestAnalyticsWebPageViewsByKindAndPage('rss_feed', events[0]!.page_id),
    ).toEqual([])
    expect(await searchRecentlyViewed('rss_feed', sid, null)).toEqual([])
  })

  it('charges by event and acknowledges an over-budget batch without writing history', async () => {
    const sid = v7()
    const request = await sessionRequest(sid)
    const original = routeRateLimitConfig.getFields()
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: true, anon_beacon: 1 })
    try {
      const events = Array.from({ length: 2 }, () => ({
        type: 'page_view',
        page_kind: 'rss_feed',
        page_id: v7(),
      }))
      await request
        .post('/api/v1/events')
        .send({ events })
        .expect(200, { accepted: 0, rejected: 2 })
      expect(await searchRecentlyViewed('rss_feed', sid, null)).toEqual([])
    } finally {
      overrideDynamicConfigFieldsForTest(routeRateLimitConfig, original)
    }
  })
})
