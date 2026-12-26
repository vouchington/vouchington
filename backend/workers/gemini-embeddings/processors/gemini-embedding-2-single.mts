import { copyExistingTopicEmbeddings } from '@services/embeddings-batch/entities/topics'
import { copyExistingPostEmbeddings } from '@services/embeddings-batch/entities/posts'
import { copyExistingRssFeedItemEmbeddings } from '@services/embeddings-batch/entities/rss-feed-items'
import {
  enqueueCreateTopicEmbeddingsBatch,
  enqueueCreatePostEmbeddingsBatch,
  enqueueCreateRssFeedItemEmbeddingsBatch,
} from '@queues/gemini-embeddings-batch/enqueues'
import { getTopicByAny } from '@services/topics/get'
import { getRssFeedItemSourceState } from '@services/rss-feed-items'
import { getPostByAny } from '@services/posts/get'
import type { Job } from 'glide-mq'
import { dispatchStoryClusteringForEmbeddedItems } from '@services/stories/clustering/dispatch'
import { enqueueBanEvasionDetectionForEmbeddedFirstCommunityPosts } from '@services/posts/ban-evasion-embedding-enqueues'

export async function processGeminiEmbedding2SingleJob(
  job: Job<{ id?: string; rss_feed_item_id?: string }>,
): Promise<unknown> {
  // Each job follows the write of its row, so a lagging replica would drop the job.
  const primary = { readOnly: false }
  switch (job.name) {
    case 'gemini-embeddings.post': {
      if (!job.data.id) throw new Error('Post job requires id in job.data')
      const post = await getPostByAny(job.data.id, primary)
      if (!post) return null
      await copyExistingPostEmbeddings({ ids: [post.id] })
      await Promise.all([
        enqueueCreatePostEmbeddingsBatch(),
        enqueueBanEvasionDetectionForEmbeddedFirstCommunityPosts([post.id]),
      ])
      return { success: true }
    }
    case 'gemini-embeddings.topic': {
      if (!job.data.id) throw new Error('Topic job requires id in job.data')
      const topic = await getTopicByAny(job.data.id, primary)
      if (!topic) return null
      await copyExistingTopicEmbeddings({ ids: [topic.id] })
      await enqueueCreateTopicEmbeddingsBatch()
      return { success: true }
    }
    case 'gemini-embeddings.rss_feed_item': {
      if (job.data.rss_feed_item_id == null) {
        throw new Error('rss_feed_item job requires rss_feed_item_id in job.data')
      }
      const rssFeedItem = await getRssFeedItemSourceState(job.data.rss_feed_item_id, primary)
      if (!rssFeedItem) return null
      await copyExistingRssFeedItemEmbeddings({ ids: [rssFeedItem.id] })
      await Promise.all([
        enqueueCreateRssFeedItemEmbeddingsBatch(),
        dispatchStoryClusteringForEmbeddedItems([job.data.rss_feed_item_id]),
      ])
      return { success: true }
    }
    default:
      throw new Error(`Unknown job type: ${job.name}`)
  }
}
