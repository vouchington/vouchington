'use client'

import { getPaginatedQueryKey } from '@vouchington/api-client/paginated-list'
import { useReaderImpressions, type ReadingList } from '@/lib/api/client/reader-impression'

/**
 * Post list component with infinite scroll
 * Displays a list of post cards, accumulating pages client-side
 */

import { PostCard } from './post-card'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { EmptyState } from '@/components/shared/empty-state'
import { useListStyle } from '@/lib/preferences/use-list-style'
import { usePostListReturn } from './use-post-list-return'
import type { PaginatedListParams } from '@/hooks/use-paginated-list'
import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import { useComposedRefs } from '@radix-ui/react-compose-refs'
import { useContext, useState } from 'react'
import { ProfileBlockContext } from '@/components/users/profile-block-context'
// ast-grep-ignore: web-no-raw-api-response-client-boundary -- PostList owns browser pagination and merges every response sidecar across server and client-fetched pages.
import type { PostsResponseBody } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'
import { HackerNewsReferencesProvider } from '@/components/hacker-news/hacker-news-references-context'
import { reportedNoteOf } from '@/components/shared/reported-note'

const AGENT_EXCLUDED_POST_TYPES = new Set(['article', 'blog_post'])

interface PostListProps {
  impressions?: ReadingList
  data: PostsResponseBody
  /** API endpoint for fetching subsequent pages, e.g. '/api/v1/posts' */
  nextPageEndpoint?: string
  /** Query params shared across all pages (excluding the `after` cursor) */
  nextPageParams?: PaginatedListParams
  /** Review topic IDs currently active as filter, for prioritizing display order */
  filterReviewTopicIds?: string[]
  /** Custom empty state to render when there are no posts */
  emptyState?: React.ReactNode
  hideDownCount?: boolean
}

const EMPTY_PAGE_PARAMS: PaginatedListParams = {}

export function PostList({
  impressions,
  data,
  nextPageEndpoint = '',
  nextPageParams = EMPTY_PAGE_PARAMS,
  filterReviewTopicIds,
  emptyState,
  hideDownCount = false,
}: PostListProps) {
  const t = useTranslations()
  const { listStyle } = useListStyle()
  const [hiddenPostIds, setHiddenPostIds] = useState<Set<string>>(() => new Set())
  const handlePostHidden = (id: string) => {
    setHiddenPostIds(previous => new Set(previous).add(id))
  }
  // nextPageEndpoint defaults to '' when absent; the !!nextPageEndpoint guard below and
  // the hook's own !endpoint guard together ensure pagination is a no-op in that case.
  const { pagination, list, remember } = usePostListReturn(data, nextPageEndpoint, nextPageParams)
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, resetKey } = pagination

  const allResults = mergePageResultsById(pages)
  const allPosts = mergeRecords(pages, page => page.posts)
  const allMetrics = mergeRecords(pages, page => page.posts_metrics)
  const allElections = mergeRecords(pages, page => page.post_elections ?? {})
  const allHtml = mergeRecords(pages, page => page.markdown_to_html ?? {})
  const allModerations = mergeRecords(pages, page => page.post_moderations ?? {})
  const allModerationElections = mergeRecords(pages, page => page.agent_moderation_elections ?? {})
  const allElectionVotes = mergeRecords(pages, page => page.election_votes ?? {})
  const allUsers = mergeRecords(pages, page => page.users ?? {})
  const allCommunities = mergeRecords(pages, page => page.communities ?? {})
  const allBookmarks = mergeRecords(pages, page => page.bookmarks ?? {})
  const allLinkEmbeds = mergeRecords(pages, page => page.post_link_embeds ?? {})
  const allHackerNewsReferences = mergeRecords(
    pages,
    page => page.post_hacker_news_references ?? {},
  )
  const visibleRows = allResults.flatMap((result, index) => {
    const post = allPosts[result.entity_id ?? result.id]
    if (!post) return []
    // Hidden comments still appear in lists. Only their thread presentation is collapsed.
    if (post.post_type !== 'comment' && (allBookmarks[post.id]?.hide || hiddenPostIds.has(post.id)))
      return []
    return [{ result, post, priority: index === 0 }]
  })
  const profile = useContext(ProfileBlockContext)
  const observeList = useReaderImpressions(
    impressions?.list_kind === 'profile_posts'
      ? { ...impressions, list_id: profile?.userId }
      : impressions,
    'post',
    getPaginatedQueryKey(nextPageEndpoint, nextPageParams),
    visibleRows.map(({ post }) => post.id),
  )
  const listRef = useComposedRefs<HTMLDivElement>(list, observeList)
  const canLoadMore = hasNextPage && !!nextPageEndpoint && !!endCursor
  return (
    <InfiniteScroll
      hasNextPage={canLoadMore}
      endCursor={endCursor}
      onLoadMore={loadMore}
      loadingMore={loadingMore}
      fetchError={fetchError}
      resetKey={resetKey}
      itemCount={visibleRows.length}
      emptyState={
        emptyState !== undefined ? (
          emptyState
        ) : (
          <EmptyState
            title={t('extracted.posts.postList.noPostsFound_3d0c20ef')}
            description={t('extracted.posts.postList.tryAdjustingYourSearchOrFilters_54f7b4c2')}
          />
        )
      }
    >
      <HackerNewsReferencesProvider references={allHackerNewsReferences}>
        {
          /* ast-grep-ignore: web-clickable-needs-pointer -- Only descendant links act on clicks (vouchington-tooling#1085). */
          <div
            ref={listRef}
            onClickCapture={remember}
            className='space-y-4'
          >
            {visibleRows.map(({ result, post, priority }) => {
              const postModerations = AGENT_EXCLUDED_POST_TYPES.has(post.post_type)
                ? undefined
                : allModerations?.[post.id]
              const moderationElectionVotes = postModerations
                ? Object.fromEntries(
                    postModerations.flatMap(m =>
                      allElectionVotes[m.id] ? [[m.id, allElectionVotes[m.id]!]] : [],
                    ),
                  )
                : undefined

              return (
                <PostCard
                  key={result.id}
                  post={post}
                  priority={priority}
                  metrics={allMetrics[post.id]}
                  election={allElections?.[post.id]}
                  html={allHtml?.[post.id]}
                  moderations={postModerations}
                  moderationElections={allModerationElections}
                  moderationElectionVotes={moderationElectionVotes}
                  electionVote={allElectionVotes[post.id]}
                  view={listStyle}
                  filterReviewTopicIds={filterReviewTopicIds}
                  sharedByUser={result.shared_by_id ? allUsers[result.shared_by_id] : undefined}
                  community={post.community_id ? allCommunities[post.community_id] : undefined}
                  sharedAt={result.shared_at}
                  shareNote={reportedNoteOf(result)}
                  linkEmbed={allLinkEmbeds[post.id]}
                  hideDownCount={hideDownCount}
                  initialSaved={allBookmarks[post.id]?.save ?? false}
                  initialHidden={allBookmarks[post.id]?.hide ?? false}
                  initialRead={allBookmarks[post.id]?.read === true}
                  onHide={handlePostHidden}
                />
              )
            })}
          </div>
        }
      </HackerNewsReferencesProvider>
    </InfiniteScroll>
  )
}
