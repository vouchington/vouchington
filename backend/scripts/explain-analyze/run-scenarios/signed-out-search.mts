import assert from 'node:assert/strict'
import { read } from '@data-stores/psql'
import { decodeUuidCursor, isNameCursor } from '@modules/pagination'
import { searchCommunityIds } from '@services/communities/search'
import { searchRssFeedRefs } from '@services/rss-feeds/search'
import { searchUrlIds } from '@services/urls/search'
import { searchUrlHostnameIds } from '@services/urls-hostnames/search'
import { registerScenarioContract } from '../plan-expectations.mts'
import { seedHostnameIds } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { captureProjection } from './capture-search-projection.mts'

const limit = 25

const activeTopic = [
  'JOIN topics ON topics.id = rss_feed_ids.topic_id',
  'topics.deleted_at IS NULL AND topics.merged_into_topic_id IS NULL',
]

export async function runSignedOutRssText() {
  // Both modes read 111 matching feeds and probe 26 active topics.
  registerScenarioContract('signed-out-rss-text', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_rss_feeds__title_trgm', 'topics_pkey'] },
      { kind: 'maxProcessedRows', relation: 'rss_feeds', max: 111 },
      { kind: 'maxProcessedRows', relation: 'topics', max: 26 },
    ],
  })
  await captureProjection(
    'signed-out-rss-text',
    'searchRssFeeds',
    ['id'],
    async () => {
      const refs = await searchRssFeedRefs({ text_search_query: '12', limit: limit + 1 })
      assert.equal(refs.length, limit + 1)
      assert.ok(refs.some(row => row.id === seedUuid(1299, '08')))
    },
    activeTopic,
  )
}

export async function runSignedOutSearch() {
  // Both modes read four URLs and one hostname on the EXPLAIN seed.
  registerScenarioContract('signed-out-url-panel', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_urls__hostname_id', 'url_hostnames_pkey'] },
      { kind: 'maxProcessedRows', relation: 'urls', max: 4 },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 1 },
    ],
  })
  await captureProjection(
    'signed-out-url-panel',
    'searchUrls',
    ['id'],
    async () => {
      const ids = await searchUrlIds({
        hostnameId: seedHostnameIds[0],
        excludeBlockedHostnames: true,
        limit,
      })
      assert.ok(ids.includes(seedUuid(0, '03')))
    },
    ['FROM url_hostnames WHERE (NOT is_blocked)'],
  )

  // Both modes read 111 substring matches or 26 trust-ranked rows (including lookahead).
  registerScenarioContract('signed-out-hostname-text', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_url_hostnames__hostname_trgm', 'url_hostnames_hostname_key'],
        anyOf: true,
      },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 111 },
    ],
  })
  registerScenarioContract('signed-out-hostname-trust', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_url_hostnames__listed_votes_score_sort__id'] },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 26 },
    ],
  })
  for (const [scenario, options] of [
    ['signed-out-hostname-text', { query: 'host-2' }],
    ['signed-out-hostname-trust', { sort: 'trust', is_blocked: false }],
  ] as const) {
    await captureProjection(
      scenario,
      'searchUrlHostnames',
      ['id', 'hostname', 'cursor_score'],
      async () => {
        const page = await searchUrlHostnameIds({ ...options, limit })
        assert.equal(new Set(page.ids).size, limit)
        assert.ok(page.page_info.has_next_page && page.page_info.end_cursor)
      },
    )
  }

  // Both modes read 26 rows each from the weekly ranking, feeds and active topics.
  registerScenarioContract('signed-out-rss-trending', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_mv_trending_rss_feeds__ranking', 'topics_pkey'] },
      { kind: 'maxProcessedRows', relation: 'mv_trending_rss_feeds', max: 26 },
      { kind: 'maxProcessedRows', relation: 'rss_feeds', max: 26 },
      { kind: 'maxProcessedRows', relation: 'topics', max: 26 },
    ],
  })
  await captureProjection(
    'signed-out-rss-trending',
    'searchRssFeeds',
    ['id', 'cursor_score'],
    async () => {
      const refs = await searchRssFeedRefs({
        sort: 'trending',
        time_range: 'week',
        limit: limit + 1,
      })
      assert.equal(refs.length, limit + 1)
      for (const [i, row] of refs.entries()) {
        assert.ok(typeof row.cursor_score === 'number')
        const previous = refs[i - 1]
        if (previous)
          assert.ok(
            previous.cursor_score! > row.cursor_score ||
              (previous.cursor_score === row.cursor_score && previous.id > row.id),
          )
      }
    },
    activeTopic,
  )

  await runCommunityPages()
}

async function runCommunityPages() {
  const { rows: eligible } = await read<{ name: string; id: string }>(
    `/* eligibleSignedOutCommunities */
    SELECT name, id FROM communities WHERE deleted_at IS NULL AND visibility = 'public'
    ORDER BY name, id LIMIT $1`,
    [2 * limit + 1],
  )
  assert.equal(eligible.length, 2 * limit + 1)
  const firstCursor = await capturePage('signed-out-community-first', 0)
  assert.ok(firstCursor)
  await capturePage('signed-out-community-after', limit, firstCursor)

  async function capturePage(scenario: string, start: number, after?: string) {
    let next: string | undefined
    // Both modes read 26 candidates, 26 keyed metrics and 26 counts.
    // The first page also filters out A Seed Private Community.
    registerScenarioContract(scenario, {
      expectations: [
        {
          kind: 'usesIndexes',
          indexes: ['idx_communities__search_name', 'idx_mv_community_search_counts__community_id'],
        },
        { kind: 'maxProcessedRows', relation: 'communities', max: start === 0 ? 53 : 52 },
        { kind: 'maxProcessedRows', relation: 'mv_community_search_counts', max: 26 },
        { kind: 'custom', name: 'searchCommunitiesEligibility' },
      ],
    })
    await captureProjection(
      scenario,
      'searchCommunities',
      [
        'id',
        'name',
        'member_count',
        'post_count',
        'list_item_count',
        'proxy_follow_count',
        'proxy_mute_count',
        'virtual_subscription_count',
      ],
      async () => {
        const page = await searchCommunityIds({ sort: 'name', limit, after })
        assert.deepEqual(
          page.ids,
          eligible.slice(start, start + limit).map(row => row.id),
        )
        const cursor = page.page_info.end_cursor
        assert.ok(page.page_info.has_next_page && cursor)
        assert.deepEqual(
          decodeUuidCursor(cursor, isNameCursor, 'Invalid community cursor'),
          eligible[start + limit - 1],
        )
        next = cursor
      },
    )
    return next
  }
}
