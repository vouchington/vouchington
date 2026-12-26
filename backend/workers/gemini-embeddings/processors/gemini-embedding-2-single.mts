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
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import { dispatchStoryClusteringForEmbeddedItems } from '@services/stories/clustering/dispatch'
import { enqueueBanEvasionDetectionForEmbeddedFirstCommunityPosts } from '@services/posts/ban-evasion-embedding-enqueues'

export async function processGeminiEmbedding2SingleJob(
  job: Job<{ id?: string; rss_feed_item_id?: string }>,
): Promise<unknown> {
  switch (job.name) {
    case 'gemini-embeddings.post': {
      if (!job.data.id) throw new Error('Post job requires id in job.data')
      const post = await getPostByAny(job.data.id)
      if (!post) throw new ReplicaRowMissingError('post', job.data.id)
      await copyExistingPostEmbeddings({ ids: [post.id] })
      await Promise.all([
        enqueueCreatePostEmbeddingsBatch(),
        enqueueBanEvasionDetectionForEmbeddedFirstCommunityPosts([post.id]),
      ])
      return { success: true }
    }
    case 'gemini-embeddings.topic': {
      if (!job.data.id) throw new Error('Topic job requires id in job.data')
      const topic = await getTopicByAny(job.data.id)
      if (!topic) throw new ReplicaRowMissingError('topic', job.data.id)
      await copyExistingTopicEmbeddings({ ids: [topic.id] })
      await enqueueCreateTopicEmbeddingsBatch()
      return { success: true }
    }
    case 'gemini-embeddings.rss_feed_item': {
      if (job.data.rss_feed_item_id == null) {
        throw new Error('rss_feed_item job requires rss_feed_item_id in job.data')
      }
      const rssFeedItem = await getRssFeedItemSourceState(job.data.rss_feed_item_id)
      if (!rssFeedItem) {
        throw new ReplicaRowMissingError('rss_feed_item', job.data.rss_feed_item_id)
      }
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
