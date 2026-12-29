import { enqueueBulkCrawlUrls } from '@queues/crawler/enqueues'
import { recoverCommunityModerationRunForPost } from '@services/communities/publications/moderation-run-recovery'
import { getOrCreateCrawlersForHostnames } from '@services/crawlers/get-or-create'
import { addEntityBloomKeys } from '@services/entity-cache/bloom-filter-repair'
import { invalidate } from '@services/entity-cache/invalidate'
import {
  getPostRecoverySourceUrlIds,
  getPostRelatedUrlIds,
} from '@services/posts/create/source-url-relation'
import { invalidateStories } from '@services/stories/cache-invalidation'
import { getPostStoryByPostId } from '@services/stories/get-post-stories'
import { getUrlsByIdBatch } from '@services/urls/get-batch'
import { normalizeKey } from '@ts-shared/utils/strings'
import { enqueueStoryPostAgent } from '@queues/ai-agents/enqueues/story-post'

type CreatedPost = {
  id: string
  slug?: string | null
  post_type: string
  url_id?: string | null
  community_id?: string | null
}

/** Rebuilds creation-only effects entirely from durable post, URL, review, and story rows. */
export async function recoverPostCreatedEffects(post: CreatedPost): Promise<void> {
  const bloomKeys = [normalizeKey(post.id)]
  if (post.slug) bloomKeys.push(normalizeKey(post.slug))
  void addEntityBloomKeys('posts', bloomKeys)

  await Promise.all([
    recoverPostUrlEffects(post),
    recoverCommunityModeration(post),
    recoverStoryEffects(post),
  ])
}

async function recoverPostUrlEffects(post: CreatedPost): Promise<void> {
  const urlIds = await getPostRecoveryUrlIds(post)
  if (urlIds.length === 0) return
  const found = (await getUrlsByIdBatch(urlIds, { readOnly: false })).filter(url => url != null)
  if (found.length === 0) return
  await invalidate.urls(...found.map(url => url.url))
  const crawlable = found.filter(url => !url.hostname.is_blocked && url.hostname.is_crawlable)
  if (crawlable.length === 0) return
  await getOrCreateCrawlersForHostnames(
    null,
    crawlable.map(url => url.hostname.id),
  )
  await enqueueBulkCrawlUrls(crawlable.map(url => ({ urlId: url.id })))
}

async function getPostRecoveryUrlIds(post: CreatedPost): Promise<string[]> {
  // DB constraint posts_creation_source_url_id_check enforces creation_source_url_id IS NULL for non-links.
  const sourceUrlIds =
    post.post_type === 'link' ? await getPostRecoverySourceUrlIds(post.id, { readOnly: false }) : []
  const storyUrlIds =
    post.post_type === 'story' ? await getPostRelatedUrlIds(post.id, { readOnly: false }) : []
  const canonicalUrlIds = post.post_type === 'link' && post.url_id ? [post.url_id] : []
  return [...new Set([...canonicalUrlIds, ...sourceUrlIds, ...storyUrlIds])]
}

/** Re-requests the C8 run for a published or waiting post; idempotent per content digest. */
async function recoverCommunityModeration(post: CreatedPost): Promise<void> {
  if (post.community_id === null) return
  await recoverCommunityModerationRunForPost(post.id)
}

async function recoverStoryEffects(post: CreatedPost): Promise<void> {
  if (post.post_type !== 'story') return
  const postStory = await getPostStoryByPostId(post.id, { readOnly: false })
  if (!postStory) return
  await invalidateStories(postStory.story_id)
  await enqueueStoryPostAgent(post.id)
}
