import { beforeAll, describe, expect, it } from 'vitest'
import type { PrivateUser } from '@services/users/types'
import { createRequest } from '@voucha/test-helpers/api/server'
// Register this package routes on the shared app singleton for route tests.
import '../index.mts'
import {
  createTestRssFeedItemWithUrl,
  createTestUrlWithHostname,
  createTestUser,
  insertTestPost,
  insertTestPostStory,
  insertTestRssFeedDirect,
  insertTestStory,
  insertTestTopic,
  setMarkdownPostVotesForTest,
  setTestItemStoryId,
} from '@voucha/test-helpers'

const POSTS = [
  { postType: 'article', page: 'article', list: '/articles.md' },
  { postType: 'blog_post', page: 'blog-post', list: '/blog.md' },
  { postType: 'discussion', page: 'discussion', list: '/discussions.md' },
  { postType: 'experience', page: 'experience', list: '/experiences.md' },
  { postType: 'review', page: 'review', list: '/reviews.md' },
  { postType: 'story', page: 'story', list: '/stories.md' },
] as const
/** A link has a page and no list of its own. */
const POST_PAGES = [...POSTS, { postType: 'link', page: 'link' }] as const

const TOPICS = [
  { topicType: 'topic', page: 'topic' },
  { topicType: 'card', page: 'card' },
  { topicType: 'bank_account', page: 'bank-account' },
  { topicType: 'rewards_program', page: 'rewards-program' },
  { topicType: 'rewards_program_status', page: 'rewards-program-status' },
  { topicType: 'referral_program', page: 'referral-program' },
  { topicType: 'rss_feed', page: 'source' },
  { topicType: 'fediverse_instance', page: 'instance' },
] as const

/** A story post is public only when it has a story with a news item. */
async function linkStory(postId: string, userId: string): Promise<void> {
  const feed = await insertTestRssFeedDirect({})
  const item = await createTestRssFeedItemWithUrl(feed.id)
  const story = await insertTestStory({ title: 'Markdown URL story' })
  await setTestItemStoryId(item.id, story.id)
  await insertTestPostStory(postId, story.id, userId)
}

describe('Markdown at a page URL plus .md', () => {
  const run = crypto.randomUUID()
  const slugOf = (type: string) => `md-url-${type.replaceAll('_', '-')}-${run}`
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
    await Promise.all([
      ...POST_PAGES.map(async ({ postType }) => {
        const postId = await insertTestPost({
          urlId: postType === 'link' ? await createTestUrlWithHostname() : undefined,
          title: `Markdown URL ${postType}`,
          slug: slugOf(postType),
          createdById: user.id,
          // A story has no Markdown of its own.
          markdown: postType === 'story' ? '' : `Body of the ${postType}.`,
          postType,
          broadcast: 'everyone',
          privacy: 'public',
        })
        if (postType === 'story') await linkStory(postId, user.id)
        await setMarkdownPostVotesForTest({ postId, countUp: 1 })
      }),
      ...TOPICS.map(({ topicType }) =>
        insertTestTopic({
          name: `Markdown URL ${topicType} ${run}`,
          slug: slugOf(topicType),
          createdById: user.id,
          topicType,
        }),
      ),
    ])
  })

  it.each(POST_PAGES)('serves a $postType at /$page/<slug>.md', async ({ postType, page }) => {
    const response = await createRequest()
      .get(`/${page}/${slugOf(postType)}.md`)
      .expect(200)
    expect(response.headers['content-type']).toContain('text/markdown')
    expect(response.headers['cache-control']).toBe('public')
    expect(response.text).toContain(`url: "https://voucha.ai/${page}/${slugOf(postType)}"`)
  })

  it.each(TOPICS)('serves a $topicType at /$page/<slug>.md', async ({ topicType, page }) => {
    const response = await createRequest()
      .get(`/${page}/${slugOf(topicType)}.md`)
      .expect(200)
    expect(response.headers['content-type']).toContain('text/markdown')
    expect(response.text).toContain(`url: "https://voucha.ai/${page}/${slugOf(topicType)}"`)
  })

  it('answers 404 under the page of another type', async () => {
    const request = createRequest()
    await request.get(`/review/${slugOf('discussion')}.md`).expect(404)
    await request.get(`/card/${slugOf('topic')}.md`).expect(404)
  })

  it('serves a user profile', async () => {
    const response = await createRequest().get(`/user/${user.username}.md`).expect(200)
    expect(response.text).toContain(`url: "https://voucha.ai/user/${user.username}"`)
  })

  it.each(POSTS)('lists only the $postType posts at $list', async ({ postType, list }) => {
    // The path decides the type, whatever the query asks for.
    const response = await createRequest()
      .get(`${list}?creator=${user.id}&post_types=comment`)
      .expect(200)
    expect(response.text.match(/^- \*\*Type\*\*: .*$/gm)).toEqual([`- **Type**: ${postType}`])
  })

  it('lists every post type at /posts.md', async () => {
    const response = await createRequest().get(`/posts.md?creator=${user.id}`).expect(200)
    for (const { postType } of POST_PAGES)
      expect(response.text).toContain(`**Type**: ${postType}\n`)
  })

  it('applies the topic filters at /topics.md', async () => {
    const response = await createRequest()
      .get(`/topics.md?slugs=${slugOf('card')}`)
      .expect(200)
    expect(response.text).toContain(`https://voucha.ai/card/${slugOf('card')}`)
    expect(response.text).not.toContain(slugOf('topic'))
  })
})
