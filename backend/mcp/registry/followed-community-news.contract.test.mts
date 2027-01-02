import { describe, expect, it } from 'vitest'
import { getRssFeedItemFeedIds } from '@services/feeds'
import {
  addCategoryToRssFeedItem,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followRssFeed,
  hideRssFeedItem,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestCommunityMember,
  insertTestProxyFollowCommunity,
  insertTestProxyMuteCommunity,
} from '@voucha/test-helpers'
import { insertTestCommunityBan } from '@voucha/test-helpers/entities/community-bans'
import { createRequest } from '@voucha/test-helpers/api/server'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

const feed_type = 'follow_communities'

async function fixture(visibility: 'private' | 'public', list_type: 'follow' | 'mute' = 'follow') {
  const [reader, owner, topic] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestTopic(),
  ])
  const community = await insertTestCommunity({
    createdById: owner.id,
    visibility,
    list_type,
  })
  const feedId = await createTestRssFeedWithTiming(topic.id)
  await insertTestCommunityListItem({
    communityId: community.id,
    itemType: 'rss_feed',
    entityId: feedId,
  })
  const item = await createTestRssFeedItemWithUrl(feedId)
  return { reader, owner, community, item, feedId }
}

describe('community news follows', () => {
  it('keeps a public community mute after a ban even for a directly followed source', async () => {
    const { reader, owner, community, item, feedId } = await fixture('public', 'mute')
    await followRssFeed(reader, feedId)
    const read = async () =>
      (await getRssFeedItemFeedIds(reader, { feed_type: 'any' })).results.map(row => row.id)
    expect(await read()).toEqual([item.id])
    await insertTestProxyMuteCommunity(reader.id, community.id)
    expect(await read()).toEqual([])
    await insertTestCommunityBan({
      communityId: community.id,
      userId: reader.id,
      bannedById: owner.id,
    })
    expect(await read()).toEqual([])
  })

  it('returns just the followed list sources and topics through REST and MCP', async () => {
    const { reader, community, item, feedId } = await fixture('public')
    const topic = await createTestTopic()
    const directFeed = await createTestRssFeedWithTiming((await createTestTopic()).id)
    await followRssFeed(reader, directFeed)
    await createTestRssFeedItemWithUrl(directFeed)
    const tagged = await createTestRssFeedItemWithUrl(directFeed)
    await addCategoryToRssFeedItem(tagged.id, topic.id)
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'topic',
      entityId: topic.id,
    })
    await insertTestCommunityMember({ communityId: community.id, userId: reader.id })
    const joined = await getRssFeedItemFeedIds(reader, { feed_type })
    expect(joined.results).toEqual([])
    expect(joined.page_info.has_next_page).toBe(false)
    await insertTestProxyFollowCommunity(reader.id, community.id)
    const request = createRequest()
    await request.authenticateAs(reader)
    const rest = await request.get('/api/v1/feeds/rss_feed_items/follow_communities').expect(200)
    const mcp = await callStructuredMcpTool(
      { ...reader, membership_plan: null },
      'read_feed',
      optionArgs('rss_items', { feed_type }),
      ['feeds:read'],
    )
    const expected = [
      expect.objectContaining({ entity_id: tagged.id }),
      expect.objectContaining({ entity_id: item.id }),
    ]
    expect(rest.body.results).toEqual(expected)
    expect(mcp.results).toEqual(expected)
    expect(mcp.page_info).toEqual(rest.body.page_info)
    await hideRssFeedItem(reader, tagged)
    expect((await getRssFeedItemFeedIds(reader, { feed_type })).results).toEqual([expected[1]])
    const muted = await insertTestCommunity({ createdById: reader.id, list_type: 'mute' })
    await insertTestCommunityListItem({
      communityId: muted.id,
      itemType: 'rss_feed',
      entityId: feedId,
    })
    await insertTestProxyMuteCommunity(reader.id, muted.id)
    expect((await getRssFeedItemFeedIds(reader, { feed_type })).results).toEqual([])
  })

  it.each(['private', 'public'] as const)(
    'requires access to a followed %s list and excludes bans',
    async visibility => {
      const { reader, owner, community, item } = await fixture(visibility)
      await insertTestProxyFollowCommunity(reader.id, community.id)
      const read = async () =>
        (await getRssFeedItemFeedIds(reader, { feed_type })).results.map(row => row.id)
      expect(await read()).toEqual(visibility === 'public' ? [item.id] : [])
      await insertTestCommunityMember({ communityId: community.id, userId: reader.id })
      expect(await read()).toEqual([item.id])
      await insertTestCommunityBan({
        communityId: community.id,
        userId: reader.id,
        bannedById: owner.id,
      })
      expect(await read()).toEqual([])
      expect((await getRssFeedItemFeedIds(reader, { feed_type: 'any' })).results).toEqual([])
    },
  )
})
