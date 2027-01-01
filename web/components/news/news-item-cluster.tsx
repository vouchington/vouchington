'use client'

import { useId, useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { NewsItemActions } from '@/components/news/news-item-actions'
import type { RssFeedItem, RssFeedItemElection, Story } from '@/types/rss-feed-items'
import type { ElectionVote, Post } from '@/types/posts'
import type { FeedStyle } from '@/lib/preferences/shared'
import type { PublicUser } from '@/types/user'
import { getPostPath } from '@/lib/post-helpers'
import { getPostSlugFromType } from '@/lib/route-configs'
import { ClusterArticle } from './cluster-article'
import { NewsItemStoryCard } from './news-item-cluster-story-card'
import type { NewsItemActionContext, RenderActionsParams } from './news-item-cluster-related-items'
import type { NewsCommunityDiscussionTarget } from './community-discussion-types'
import { getRelatedUrls } from './related-urls'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { UrlEmbed } from '@/types/api-responses/posts-topics-and-feeds'
import type { ReportedNote } from '@/components/shared/reported-note'

interface NewsItemClusterProps {
  attribution?: ReactNode
  primary: RssFeedItem
  primaryElection?: RssFeedItemElection | null
  primaryElectionVote?: ElectionVote | null
  storyItems: RssFeedItem[]
  hasMoreStoryItems?: boolean
  loadingStoryItems?: boolean
  storyLoadError?: boolean
  onLoadStoryMore?: () => void | Promise<void>
  story?: Story
  storyPost?: Post
  view: FeedStyle
  relatedPosts?: Post[]
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
  viewerBookmarks?: Record<string, boolean>
  storyRelatedUrlIds?: string[]
  thumbnailUrls?: Record<string, string>
  embeds?: Record<string, UrlEmbed>
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  storyItemActionContexts?: Record<string, NewsItemActionContext>
  sharedByUser?: PublicUser
  sharedAt?: string
  shareNote?: ReportedNote
}

const EMPTY_STORY_ITEM_ACTION_CONTEXTS: NonNullable<
  NewsItemClusterProps['storyItemActionContexts']
> = {}
const EMPTY_RELATED_POSTS: Post[] = []

export function NewsItemCluster({
  attribution,
  primary,
  primaryElection,
  primaryElectionVote,
  storyItems,
  hasMoreStoryItems = false,
  loadingStoryItems = false,
  storyLoadError = false,
  onLoadStoryMore,
  story,
  storyPost,
  view,
  relatedPosts = EMPTY_RELATED_POSTS,
  communityDiscussionTarget,
  viewerBookmarks,
  storyRelatedUrlIds,
  thumbnailUrls,
  embeds,
  expanded,
  onExpandedChange,
  storyItemActionContexts = EMPTY_STORY_ITEM_ACTION_CONTEXTS,
  sharedByUser,
  sharedAt,
  shareNote,
}: NewsItemClusterProps) {
  const t = useTranslations()
  const [localExpanded, setLocalExpanded] = useState(false)
  const storyItemsId = useId()
  const isExpanded = expanded ?? localExpanded

  const allStoryRelatedUrlIds = [
    ...new Set(storyRelatedUrlIds ?? [primary.url.id, ...storyItems.map(i => i.url.id)]),
  ]
  const allStoryRelatedUrls = getRelatedUrls([primary, ...storyItems], allStoryRelatedUrlIds)

  const setExpanded = (nextExpanded: boolean) => {
    if (expanded === undefined) setLocalExpanded(nextExpanded)
    onExpandedChange?.(nextExpanded)
  }

  const filteredRelatedPosts = storyPost
    ? relatedPosts.filter(p => p.id !== storyPost.id)
    : relatedPosts

  const filteredStoryItemActionContexts = storyPost
    ? Object.fromEntries(
        Object.entries(storyItemActionContexts).map(([id, ctx]) => [
          id,
          { ...ctx, relatedPosts: ctx.relatedPosts.filter(p => p.id !== storyPost.id) },
        ]),
      )
    : storyItemActionContexts

  const renderOfficialBadge = (item: RssFeedItem) =>
    story?.official_rss_feed_item_id === item.id ? (
      <Badge
        variant='outline'
        className='w-fit text-xs'
      >
        {t('extracted.news.newsItemCluster.officialSource_a0d02d2d')}
      </Badge>
    ) : null

  const renderActions = ({
    item,
    modalHref,
    election,
    electionVote,
    itemRelatedPosts,
    itemViewerBookmarks,
    readAction,
  }: RenderActionsParams) => (
    <NewsItemActions
      item={item}
      election={election}
      electionVote={electionVote}
      relatedPosts={itemRelatedPosts}
      communityDiscussionTarget={communityDiscussionTarget}
      communityDiscussionUrls={allStoryRelatedUrls}
      viewerBookmarks={itemViewerBookmarks}
      leadingHref={modalHref}
      readAction={readAction}
      hasStoryPost={!!storyPost}
    />
  )

  const renderPrimaryActions = (modalHref: string, readAction: ReactNode) =>
    renderActions({
      item: primary,
      election: primaryElection,
      electionVote: primaryElectionVote,
      itemRelatedPosts: filteredRelatedPosts,
      itemViewerBookmarks: viewerBookmarks,
      modalHref,
      readAction,
    })

  const storyPostHref = storyPost
    ? getPostPath(getPostSlugFromType(storyPost.post_type), storyPost)
    : null

  const hasStoryHeader = !!(story?.title || story?.published_at || story?.cluster_reason)
  if (storyItems.length === 0 && !hasStoryHeader && !hasMoreStoryItems) {
    return (
      <ClusterArticle
        initialRead={viewerBookmarks?.read === true}
        item={primary}
        view={view}
        badge={story ? renderOfficialBadge(primary) : attribution}
        thumbnailUrl={thumbnailUrls?.[primary.id]}
        embed={embeds?.[primary.id]}
        sharedByUser={sharedByUser}
        sharedAt={sharedAt}
        shareNote={shareNote}
        footer={renderPrimaryActions}
      />
    )
  }

  return (
    <NewsItemStoryCard
      initialRead={viewerBookmarks?.read === true}
      filteredStoryItemActionContexts={filteredStoryItemActionContexts}
      isExpanded={isExpanded}
      primary={primary}
      renderActions={renderActions}
      renderOfficialBadge={renderOfficialBadge}
      renderPrimaryActions={renderPrimaryActions}
      setExpanded={setExpanded}
      sharedAt={sharedAt}
      shareNote={shareNote}
      sharedByUser={sharedByUser}
      story={story}
      storyItems={storyItems}
      hasMoreStoryItems={hasMoreStoryItems}
      loadingStoryItems={loadingStoryItems}
      storyLoadError={storyLoadError}
      onLoadStoryMore={onLoadStoryMore}
      storyItemsId={storyItemsId}
      storyPostHref={storyPostHref}
      view={view}
      thumbnailUrls={thumbnailUrls}
      embeds={embeds}
    />
  )
}
