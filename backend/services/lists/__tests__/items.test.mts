import { describe, it, expect, beforeAll } from 'vitest'
import {
  createTestUser,
  insertEntityRelation,
  createRandomString,
  insertTestPost,
  insertTestTopic,
  createTestRssFeedItemWithUrl,
  deleteTestPost,
  deleteTestPostSlugs,
  setPostAiSummaryMarkdownForTest,
  insertTestRssFeed,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@voucha/types/entities/user'
import { createList } from '../lists.mts'
import { addListItem, removeListItem, searchListItems } from '../items.mts'
import { updateRssFeedById } from '../../rss-feeds/update.mts'

describe('items service', () => {
  let user: PrivateUser
  let listId: string
  let postId: string
  let rssFeedItemId: string
  let rssFeedItemTitle: string
  let postTitle: string

  beforeAll(async () => {
    user = await createTestUser()
    const list = await createList(user.id, WEB_PROVENANCE, {
      name: `Items Test ${createRandomString(8)}`,
    })
    listId = list.id

    const topicId = await insertTestTopic({
      name: `Items Topic ${createRandomString(8)}`,
      slug: `items-topic-${createRandomString(8)}`,
      createdById: user.id,
    })
    postTitle = `Items Post ${createRandomString(8)}`
    postId = await insertTestPost({
      title: postTitle,
      slug: `items-post-${createRandomString(8)}`,
      createdById: user.id,
      markdown: 'test content',
    })
    const feedId = await insertTestRssFeed({
      topicId,
      title: `Items Feed ${createRandomString(8)}`,
    })
    const item = await createTestRssFeedItemWithUrl(feedId)
    rssFeedItemId = item.id
    rssFeedItemTitle = item.title
  })

  describe('addListItem', () => {
    it('adds an rss_feed_item to a list', async () => {
      const item = await addListItem(listId, 'rss_feed_item', rssFeedItemId)
      expect(item.__entity_type).toBe('list_item')
      expect(item.list_id).toBe(listId)
      expect(item.item_type).toBe('rss_feed_item')
      expect(item.entity_id).toBe(rssFeedItemId)
      expect(item.entity_label).toBe(rssFeedItemTitle)
    })

    it('is idempotent on duplicate add (returns existing row)', async () => {
      const listId2 = (
        await createList(user.id, WEB_PROVENANCE, { name: `Idempotent ${createRandomString(8)}` })
      ).id
      const item1 = await addListItem(listId2, 'post', postId)
      const item2 = await addListItem(listId2, 'post', postId)
      expect(item1.id).toBe(item2.id)
    })

    it('adds a post to a list', async () => {
      const item = await addListItem(listId, 'post', postId)
      expect(item.item_type).toBe('post')
      expect(item.entity_id).toBe(postId)
      expect(item.entity_label).toBe(postTitle)
    })
  })

  describe('removeListItem', () => {
    it('removes an RSS item once and returns 404 on repeated removal', async () => {
      const list = await createList(user.id, WEB_PROVENANCE, {
        name: `Remove RSS ${createRandomString(8)}`,
      })
      await addListItem(list.id, 'rss_feed_item', rssFeedItemId)
      expect((await searchListItems(list.id)).results).toMatchObject([{ entity_id: rssFeedItemId }])

      await removeListItem(list.id, 'rss_feed_item', rssFeedItemId)
      expect((await searchListItems(list.id)).results).toEqual([])
      await expect(removeListItem(list.id, 'rss_feed_item', rssFeedItemId)).rejects.toMatchObject({
        status: 404,
      })
    })

    it('removes an item from the list', async () => {
      const listId3 = (
        await createList(user.id, WEB_PROVENANCE, { name: `Remove Test ${createRandomString(8)}` })
      ).id
      await addListItem(listId3, 'post', postId)
      await removeListItem(listId3, 'post', postId)

      const { results } = await searchListItems(listId3)
      const found = results.find(i => i.entity_id === postId)
      expect(found).toBeUndefined()
    })

    it('throws 404 when item not found', async () => {
      await expect(
        removeListItem(listId, 'post', '00000000-0000-7000-8000-000000000000'),
      ).rejects.toMatchObject({ status: 404 })
    })
  })

  describe('searchListItems', () => {
    it.each([
      ['# Useful **comment** with a [link](https://example.com)', '', 'Useful comment with a link'],
      ['   ', '**Summary** content', 'Summary content'],
    ])('labels a no-slug comment from plain text: %s', async (markdown, summary, expectedLabel) => {
      const commentId = await insertTestPost({
        title: '',
        slug: `temporary-comment-${createRandomString(8)}`,
        createdById: user.id,
        markdown,
        postType: 'comment',
        rootId: postId,
        parentId: postId,
      })
      await deleteTestPostSlugs(commentId)
      await setPostAiSummaryMarkdownForTest({ postId: commentId, aiSummaryMarkdown: summary })
      const commentList = await createList(user.id, WEB_PROVENANCE, {
        name: `Comment list ${createRandomString(8)}`,
      })
      const added = await addListItem(commentList.id, 'post', commentId)
      const found = (await searchListItems(commentList.id, { currentUserId: user.id })).results

      expect(added.entity_label).toBe(expectedLabel)
      expect(found[0]?.entity_label).toBe(expectedLabel)
    })

    it('keeps a missing label factual through add, duplicate add, and search for an untitled no-slug comment', async () => {
      const commentId = await insertTestPost({
        title: '',
        slug: `whitespace-comment-${createRandomString(8)}`,
        createdById: user.id,
        markdown: '   ',
        postType: 'comment',
        rootId: postId,
        parentId: postId,
      })
      await deleteTestPostSlugs(commentId)
      const commentList = await createList(user.id, WEB_PROVENANCE, {
        name: `Whitespace list ${createRandomString(8)}`,
      })
      const added = await addListItem(commentList.id, 'post', commentId)
      const found = (await searchListItems(commentList.id, { currentUserId: user.id })).results

      const duplicate = await addListItem(commentList.id, 'post', commentId)
      expect(duplicate.id).toBe(added.id)
      expect(added.entity_label).toBeNull()
      expect(duplicate.entity_label).toBeNull()
      expect(found[0]?.entity_label).toBeNull()
    })

    it('hydrates labels for both entity types in the list query', async () => {
      const { results } = await searchListItems(listId)
      expect(results.length).toBeGreaterThanOrEqual(1)
      expect(results.find(item => item.entity_id === postId)?.entity_label).toBe(postTitle)
      expect(results.find(item => item.entity_id === rssFeedItemId)?.entity_label).toBe(
        rssFeedItemTitle,
      )
    })
    it('hides a feed item after its only source feed is disabled', async () => {
      const list = await createList(user.id, WEB_PROVENANCE, {
        name: `Disabled feed ${createRandomString(8)}`,
      })
      const topicId = await insertTestTopic({
        name: `Disabled feed ${createRandomString(8)}`,
        slug: `disabled-feed-${createRandomString(8)}`,
        createdById: user.id,
      })
      const feedId = await insertTestRssFeed({
        topicId,
        title: `Disabled ${createRandomString(8)}`,
      })
      const item = await createTestRssFeedItemWithUrl(feedId)
      await addListItem(list.id, 'rss_feed_item', item.id)
      expect((await searchListItems(list.id)).results.map(row => row.entity_id)).toContain(item.id)

      await updateRssFeedById(feedId, { is_enabled: false })
      expect((await searchListItems(list.id)).results.map(row => row.entity_id)).not.toContain(
        item.id,
      )
    })

    it('filters by mediaType (rss_feed_item media type)', async () => {
      // article is the default media_type for new rss_feed_items
      const { results } = await searchListItems(listId, { mediaType: 'article' })
      for (const item of results) {
        expect(item.media_type).toBe('article')
      }
    })

    it('returns page_info', async () => {
      const { page_info } = await searchListItems(listId)
      expect(page_info).toHaveProperty('has_next_page')
    })

    it('skips a deleted post and still fills the following page', async () => {
      const list = await createList(user.id, WEB_PROVENANCE, {
        name: `Deleted page ${createRandomString(8)}`,
      })
      const older = await insertTestPost({
        title: `Older ${createRandomString(8)}`,
        slug: `older-${createRandomString(8)}`,
        createdById: user.id,
        markdown: 'older',
      })
      const middle = await insertTestPost({
        title: `Middle ${createRandomString(8)}`,
        slug: `middle-${createRandomString(8)}`,
        createdById: user.id,
        markdown: 'middle',
      })
      const newer = await insertTestPost({
        title: `Newer ${createRandomString(8)}`,
        slug: `newer-${createRandomString(8)}`,
        createdById: user.id,
        markdown: 'newer',
      })
      await addListItem(list.id, 'post', older)
      await addListItem(list.id, 'post', middle)
      await addListItem(list.id, 'post', newer)
      await deleteTestPost(middle)

      const first = await searchListItems(list.id, { limit: 1, currentUserId: user.id })
      expect(first.results.map(item => item.entity_id)).toEqual([newer])
      expect(first.page_info.has_next_page).toBe(true)
      const second = await searchListItems(list.id, {
        limit: 1,
        after: first.page_info.end_cursor ?? undefined,
        currentUserId: user.id,
      })
      expect(second.results.map(item => item.entity_id)).toEqual([older])
      expect(second.page_info.has_next_page).toBe(false)
    })
  })

  describe('read filter', () => {
    beforeAll(async () => {
      // addListItem is idempotent (INSERT ... ON CONFLICT falls back to SELECT of the
      // existing row), so this is safe whether or not the 'addListItem' describe block above
      // already ran. Without it, running this describe block (or a single test inside it) via
      // a Vitest title filter skips those earlier tests, listId ends up with no items at all,
      // and every assertion below observes an empty result regardless of the read-state logic
      // under test.
      await addListItem(listId, 'rss_feed_item', rssFeedItemId)
      await addListItem(listId, 'post', postId)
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
})
