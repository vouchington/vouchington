import { clearTopicMarkers, createTestUser } from './statement-actor.mts'
import { createHash } from 'node:crypto'
import { insertTestPostImage } from '@voucha/test-helpers/entities/images-post-placements'
import {
  createTestRssFeedItemWithUrl,
  createTestTopic,
  insertTestImage,
  insertTestCrawl,
  insertTestCrawlChunksBulk,
  insertTestUrl,
  insertTestUrlHostname,
  insertEntityRelation,
  insertTestCommunity,
  createRandomString,
  insertTestPost,
  insertTestRssFeed,
  insertTestStory,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { insertTestFediverseInstanceExtension } from '@voucha/test-helpers/entities/fediverse-instances'
import { insertTestList, insertTestListRssFeedItem } from '@voucha/test-helpers/entities/lists'

export async function contentPaths(): Promise<Record<string, string>> {
  const author = await createTestUser()
  const term = `budget${createRandomString(12)}`
  await insertTestCommunity({ name: term, createdById: author.id })
  await insertTestUrlHostname({ hostname: `${term}.example.com`, is_crawlable: true })
  const postId = await insertTestPost({
    title: `Podcast discussion ${term}`,
    slug: `discussion-${author.id}`,
    createdById: author.id,
    markdown: 'Discuss the episode.',
  })
  const commentId = await insertTestPost({
    title: '',
    slug: `reply-${author.id}`,
    createdById: author.id,
    markdown: 'Episode notes',
    postType: 'comment',
    parentId: postId,
    rootId: postId,
  })
  const topic = await createTestTopic({ user: author, name: term })
  await insertTestPostImage({ postId, imageId: await insertTestImage(author.id) })
  await insertEntityRelation('relation__post__category__topic', postId, topic.id)
  const feedId = await insertTestRssFeed({
    topicId: topic.id,
    title: `Podcast ${author.id}`,
    feedType: 'podcast',
  })
  await clearTopicMarkers(topic.id)
  const item = await createTestRssFeedItemWithUrl(feedId, { title: term })
  const story = await insertTestStory({ title: 'Episode coverage' })
  await setTestItemStoryId(item.id, story.id)
  const list = await insertTestList({
    ownerUserId: author.id,
    name: 'Episodes',
    visibility: 'public',
  })
  await insertTestListRssFeedItem({ listId: list.id, rssFeedItemId: item.id })
  const instance = await createTestTopic({
    user: await createTestUser({ administrator: true }),
    topic_type: 'fediverse_instance',
    name: `Instance ${author.id.replaceAll('-', '')}`,
    hostname: `social-${author.id}.example.com`,
  })
  await insertTestFediverseInstanceExtension({ topicId: instance.id })

  return {
    '/api/v1/search': `/api/v1/search?q=${term}`,
    '/api/v1/web-search': await webSearchPath(author.id),
    '/api/v1/web-search/random': `/api/v1/web-search/random?query=${author.id.replaceAll('-', '')}`,
    '/api/v1/posts': `/api/v1/posts?creator=${author.id}`,
    '/api/v1/posts/:idOrSlug': `/api/v1/posts/${postId}`,
    '/api/v1/posts/:idOrSlug/ancestors': `/api/v1/posts/${commentId}/ancestors`,
    '/api/v1/posts/:idOrSlug/descendants': `/api/v1/posts/${postId}/descendants`,
    '/api/v1/posts/:idOrSlug/images': `/api/v1/posts/${postId}/images`,
    '/api/v1/posts/:postId/dispute-annotation': `/api/v1/posts/${postId}/dispute-annotation`,
    '/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType': `/api/v1/entity-relations/post/${postId}/category/topic`,
    // Leave the chapters URL unset so profiling never fetches a publisher’s chapter file.
    '/api/v1/podcast-episodes/:id/chapters': `/api/v1/podcast-episodes/${item.id}/chapters`,
    '/api/v1/stories/:id': `/api/v1/stories/${story.id}`,
    '/api/v1/rss-feeds': `/api/v1/rss-feeds?topic=${topic.id}`,
    '/api/v1/rss-feeds/:id': `/api/v1/rss-feeds/${feedId}`,
    '/api/v1/rss-feed-items': `/api/v1/rss-feed-items?rss_feed=${feedId}`,
    '/api/v1/rss-feed-items/:id': `/api/v1/rss-feed-items/${item.id}`,
    '/api/v1/lists/:id': `/api/v1/lists/${list.id}`,
    '/api/v1/lists/:id/items': `/api/v1/lists/${list.id}/items`,
    '/api/v1/fediverse/instances': `/api/v1/fediverse/instances?q=${author.id.replaceAll('-', '')}`,
    '/api/v1/admin/fediverse/instances/:id/integration-status': `/api/v1/admin/fediverse/instances/${instance.id}/integration-status`,
    '/api/v1/fediverse/instances/:id': `/api/v1/fediverse/instances/${instance.id}`,
    // A single character stays below the external providers' search threshold.
    '/api/v1/fediverse/search': '/api/v1/fediverse/search?q=a',
  }
}

async function webSearchPath(authorId: string) {
  const token = authorId.replaceAll('-', '')
  const hostname = `search-${token}.example.com`
  const hostnameId = await insertTestUrlHostname({ hostname, is_crawlable: true })
  const urlId = await insertTestUrl({ hostnameId, url: `https://${hostname}/article` })
  await insertEntityRelation('relation__user__vouch__url', authorId, urlId)
  const markdown = `Discussion of ${token}`
  const { id: crawlId } = await insertTestCrawl({ urlId, statusCode: 200, markdown })
  await insertTestCrawlChunksBulk([
    {
      urlId,
      crawlId,
      orderIndex: 0,
      markdown,
      contentSha256: createHash('sha256').update(markdown).digest('hex'),
    },
  ])
  return `/api/v1/web-search?query=${token}`
}
