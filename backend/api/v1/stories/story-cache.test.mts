import { describe, expect, it } from 'vitest'
import { advanceAnonymousCacheGeneration } from '@services/entity-cache/anonymous-cache-generation'
import { createTestUser, setTestItemStoryId } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { insertTestCrawl } from '@voucha/test-helpers/entities/crawls'
import { createTestStoryMembers } from '@voucha/test-helpers/entities/story-member-pages'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

describe('anonymous story cache', () => {
  it('refreshes anonymous story embeds after legal invalidation and bypasses them for members', async () => {
    const fixture = await createTestStoryMembers(1)
    const id = fixture.itemIds[0]!
    const path = `/api/v1/stories/${fixture.story.id}`
    const request = createRequest()
    const load = async () => (await request.get(path).expect(200)).body
    const before = await settleCacheFills(load)
    expect(before.item_ids).toEqual([id])

    const audio = 'https://example.com/story-update.mp3'
    await insertTestCrawl({
      urlId: fixture.urlId,
      statusCode: 200,
      markdown: '',
      metaTags: { 'og:audio': audio },
    })
    const member = createRequest()
    await member.authenticateAs(await createTestUser())
    const live = await member.get(path).expect(200)
    expect(live.body.rss_feed_item_embeds[id]).toMatchObject({ enclosure_url: audio })
    await advanceAnonymousCacheGeneration()
    const refreshed = await load()
    expect(refreshed.rss_feed_item_embeds[id]).toMatchObject({ enclosure_url: audio })

    const excluded = await request.get(path).query({ exclude_item_id: id }).expect(200)
    expect(excluded.body.item_ids).toEqual([])
    expect(excluded.body.rss_feed_item_embeds).toEqual({})
    await setTestItemStoryId(id, null)
    const removed = await load()
    expect(removed.item_ids).toEqual([])
    expect(removed.rss_feed_item_embeds).toEqual({})
  })
})
