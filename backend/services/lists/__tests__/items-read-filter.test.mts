import { describe, it, expect, beforeAll } from 'vitest'
import type { PrivateUser } from '@voucha/types/entities/user'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { entityRelationsWorkConfig } from '@services/entity-relations/work-limits'
import {
  createTestUser,
  insertEntityRelation,
  createRandomString,
  insertTestPost,
  insertTestTopic,
  createTestRssFeedItemWithUrl,
  insertTestRssFeed,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createList } from '../lists.mts'
import { addListItem, searchListItems } from '../items.mts'

describe('read filter', () => {
  let user: PrivateUser
  let listId: string
  let postId: string
  let rssFeedItemId: string

  beforeAll(async () => {
    user = await createTestUser()
    const list = await createList(user.id, WEB_PROVENANCE, { name: createRandomString(8) })
    listId = list.id
    const topicId = await insertTestTopic({
      name: createRandomString(8),
      slug: createRandomString(8),
      createdById: user.id,
    })
    postId = await insertTestPost({
      title: createRandomString(8),
      slug: createRandomString(8),
      createdById: user.id,
      markdown: 'test content',
    })
    const feedId = await insertTestRssFeed({ topicId, title: createRandomString(8) })
    rssFeedItemId = (await createTestRssFeedItemWithUrl(feedId)).id
    await addListItem(listId, 'rss_feed_item', rssFeedItemId)
    await addListItem(listId, 'post', postId)
  })

  it('continues after a read post fills the first scan window', async () => {
    const restore = overrideDynamicConfigFieldsForTest(entityRelationsWorkConfig, {
      unread_candidate_limit: 1,
    })
    try {
      const reader = await createTestUser()
      const list = await createList(reader.id, WEB_PROVENANCE, { name: createRandomString(8) })
      await addListItem(list.id, 'rss_feed_item', rssFeedItemId)
      await addListItem(list.id, 'post', postId)
      await insertEntityRelation('relation__user__read__post', reader.id, postId)
      const options = { currentUserId: reader.id, read: false }
      const first = await searchListItems(list.id, options)
      expect(first.results).toEqual([])
      expect(first.page_info.has_next_page).toBe(true)
      const next = await searchListItems(list.id, {
        ...options,
        after: first.page_info.end_cursor!,
      })
      expect(next.results.map(item => item.entity_id)).toEqual([rssFeedItemId])
      expect(next.page_info.has_next_page).toBe(false)
    } finally {
      restore()
    }
  })

  it('keeps the matching lookahead reachable when the unread window spans both types', async () => {
    const reader = await createTestUser()
    const options = { currentUserId: reader.id, read: false, limit: 1 }
    const first = await searchListItems(listId, options)
    expect(first.results.map(item => item.entity_id)).toEqual([postId])
    expect(first.page_info.has_next_page).toBe(true)
    const next = await searchListItems(listId, { ...options, after: first.page_info.end_cursor! })
    expect(next.results.map(item => item.entity_id)).toEqual([rssFeedItemId])
    expect(next.page_info.has_next_page).toBe(false)
  })

  it('keeps only matching RSS entries when unread is combined with a media filter', async () => {
    const reader = await createTestUser()
    const options = { currentUserId: reader.id, read: false, mediaType: 'article' }
    const page = await searchListItems(listId, options)
    expect(page.results.map(item => item.entity_id)).toEqual([rssFeedItemId])
    await insertEntityRelation('relation__user__read__rss_feed_item', reader.id, rssFeedItemId)
    expect((await searchListItems(listId, options)).results).toEqual([])
  })

  it('returns only read items when read=true', async () => {
    await insertEntityRelation('relation__user__read__rss_feed_item', user.id, rssFeedItemId)
    const { results } = await searchListItems(listId, {
      read: true,
      currentUserId: user.id,
    })
    const ids = results.map(r => r.entity_id)
    expect(ids).toContain(rssFeedItemId)
    expect(ids).not.toContain(postId)
  })

  it('excludes read items when read=false', async () => {
    await insertEntityRelation('relation__user__read__rss_feed_item', user.id, rssFeedItemId)
    const { results } = await searchListItems(listId, {
      read: false,
      currentUserId: user.id,
    })
    const ids = results.map(r => r.entity_id)
    expect(ids).not.toContain(rssFeedItemId)
  })

  it('applies no filter when currentUserId is absent', async () => {
    // Mark rssFeedItemId read here (idempotent) rather than relying on an earlier test's
    // side effect, so this test's own read/unread precondition holds regardless of whether
    // the preceding tests in this describe block ran (e.g. under a Vitest title filter).
    // postId stays unread; without currentUserId the read/unread clause must not be
    // applied, so both items should still be returned.
    await insertEntityRelation('relation__user__read__rss_feed_item', user.id, rssFeedItemId)
    const { results } = await searchListItems(listId, { read: true })
    const ids = results.map(r => r.entity_id)
    expect(ids).toContain(rssFeedItemId)
    expect(ids).toContain(postId)
  })
})
