'use client'

import { HackerNewsReferencesProvider } from '@/components/hacker-news/hacker-news-references-context'
import { Pin } from 'lucide-react'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { EmptyState } from '@/components/shared/empty-state'
import { PostCard } from '@/components/posts/post-card'
import { usePaginatedList, type PaginatedListParams } from '@/hooks/use-paginated-list'
import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import type { CommunityPostsResponseBody } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'
import { CommunityContributeActions } from './community-contribute-actions'
import type { ContributionWait } from '@/lib/api/contribution-limit-message'
import { useHackerNewsReferenceRefresh } from '@/components/hacker-news/use-hacker-news-reference-refresh'

interface CommunityFeedProps {
  data: CommunityPostsResponseBody
  communitySlug: string
  canCreatePost?: boolean
  /** Why posting is on hold and for how long, so the wait shows before anyone clicks Start. */
  contributionWait?: ContributionWait | null
  allowReviewPosts?: boolean
  allowExperiencePosts?: boolean
  nextPageParams?: PaginatedListParams
}

const EMPTY_PAGE_PARAMS: PaginatedListParams = {}

export function CommunityFeed({
  data,
  communitySlug,
  canCreatePost = false,
  contributionWait = null,
  allowReviewPosts = false,
  allowExperiencePosts = false,
  nextPageParams = EMPTY_PAGE_PARAMS,
}: CommunityFeedProps) {
  const t = useTranslations()
  const endpoint = `/api/v1/communities/${encodeURIComponent(communitySlug)}/posts`
  const pagination = usePaginatedList(data, endpoint, nextPageParams)
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    pagination
  const retryReferenceRefresh = useHackerNewsReferenceRefresh(
    pagination.refreshLoadedPages,
    endpoint,
    nextPageParams,
    pagination.fetchError,
    pagination.resetKey,
  )
  const pinnedPostIds = data.pinned_post_ids ?? []
  const results = mergePageResultsById(pages).filter(r => !pinnedPostIds.includes(r.id))
  const posts = mergeRecords(pages, page => page.posts)
  const visiblePosts = results.flatMap(result => {
    const post = posts[result.id]
    return post ? [post] : []
  })
  const metrics = mergeRecords(pages, page => page.posts_metrics)
  const communities = mergeRecords(pages, page => page.communities ?? {})
  const hackerNewsReferences = mergeRecords(pages, page => page.post_hacker_news_references ?? {})
  const linkEmbeds = mergeRecords(pages, page => page.post_link_embeds ?? {})
  const pinnedPosts = pinnedPostIds.flatMap(id => (data.posts[id] ? [data.posts[id]] : []))
  const contributeActions = canCreatePost ? (
    <CommunityContributeActions
      communitySlug={communitySlug}
      allowReviewPosts={allowReviewPosts}
      allowExperiencePosts={allowExperiencePosts}
      contributionWait={contributionWait}
    />
  ) : null
  if (pinnedPosts.length === 0 && visiblePosts.length === 0 && !(hasNextPage && endCursor)) {
    return (
      <EmptyState
        icon='pen-line'
        title={t('extracted.communities.communityFeed.noPostsYet_f2bd6770')}
        description={t('extracted.communities.communityFeed.beTheFirstToPostIn_9d6339df')}
      >
        {contributeActions}
      </EmptyState>
    )
  }

  return (
    <HackerNewsReferencesProvider references={hackerNewsReferences}>
      {contributeActions}
      {pinnedPosts.length > 0 && (
        <div className='space-y-3'>
          {pinnedPosts.map(post => (
            <div
              key={post.id}
              className='border-l-2 border-l-primary pl-3'
            >
              <div
                className='mb-2 flex items-center gap-1 text-xs font-medium text-primary'
                data-pw='community-feed-pinned-badge'
              >
                <Pin className='h-3 w-3' />
                <span>{t('extracted.communities.communityFeed.pinned_f20c8794')}</span>
              </div>
              <PostCard
                post={post}
                metrics={metrics[post.id]}
                community={post.community_id ? communities[post.community_id] : undefined}
                linkEmbed={linkEmbeds[post.id]}
              />
            </div>
          ))}
        </div>
      )}
      <InfiniteScroll
        itemCount={visiblePosts.length}
        hasNextPage={hasNextPage && !!endCursor}
        endCursor={endCursor}
        onLoadMore={retryReferenceRefresh.handleLoadMore(loadMore)}
        loadingMore={loadingMore}
        fetchError={fetchError}
        clearError={clearError}
        resetKey={resetKey}
      >
        <div className='space-y-3'>
          {visiblePosts.map(post => (
            <PostCard
              key={post.id}
              post={post}
              metrics={metrics[post.id]}
              community={post.community_id ? communities[post.community_id] : undefined}
              linkEmbed={linkEmbeds[post.id]}
            />
          ))}
        </div>
      </InfiniteScroll>
    </HackerNewsReferencesProvider>
  )
}
