import { clearEntryMarkers, createTestUser } from './statement-actor.mts'
import { caches } from '../../services/entity-cache/caches.mts'
import { topicCacheGroups } from '../../services/entity-cache/topic-feed-keys.mts'
import { insertTopicRecommendationForRetention } from '../history-retention-seeds.mts'
import { encodeCursor } from '@modules/pagination'
import { topHashtagsCursorScope } from '../../services/topics/top-hashtags.mts'
import { insertTestPost, createRandomString, createTestPost } from '@voucha/test-helpers'
import {
  createTopHashtagAliasForTest,
  createTopHashtagPostSourceForTest,
} from '../entities/top-hashtags.mts'
import { refreshMaterializedViewForTest } from '../refresh-materialized-view-for-test.mts'

async function topHashtagsPath(topicId: string) {
  const q = `tag${createRandomString(12)}`
  const topicAliasId = await createTopHashtagAliasForTest(topicId, q)
  // Let the warm budget request refill entries evicted by the alias write.
  const groups = await topicCacheGroups([topicId])
  await Promise.all([
    ...groups.map(({ cache, keys }) => clearEntryMarkers(cache, keys)),
    clearEntryMarkers(caches.topic_metrics, [topicId]),
  ])
  // The materialized view requires three distinct contributors.
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      const user = await createTestUser()
      const post = await createTestPost({ user, title: `Discussion ${user.id}` })
      await createTopHashtagPostSourceForTest({
        postId: post.id,
        topicAliasId,
        userId: user.id,
        authoredToken: `#${q}`,
      })
    }),
  )
  await refreshMaterializedViewForTest('mv_top_hashtags')
  // The scan cap applies before the text filter. Start at the newest three-item rows.
  const cursor = {
    item_count: 3,
    latest_content_at: new Date(Date.now() + 1000).toISOString(),
    latest_content_id: topicId,
    topic_alias_id: topicAliasId,
    scope: topHashtagsCursorScope({ q }),
  }
  return `/api/v1/topics/top-hashtags?q=${q}&limit=1&after=${encodeURIComponent(encodeCursor(cursor))}`
}

export async function topicDiscoveryPaths(authorId: string, topicId: string) {
  const suggestion = await insertTestPost({
    title: 'New topic',
    slug: `suggestion-${authorId}`,
    postType: 'topic_recommendation',
    createdById: authorId,
    markdown: 'Suggest a new topic.',
  })
  await insertTopicRecommendationForRetention(suggestion)

  return {
    // A slug finds the pending recommendation without requesting a semantic embedding for a title.
    '/api/v1/topics/duplicates': `/api/v1/topics/duplicates?topic_slug=retention-${suggestion}`,
    '/api/v1/topics/top-hashtags': await topHashtagsPath(topicId),
  }
}
