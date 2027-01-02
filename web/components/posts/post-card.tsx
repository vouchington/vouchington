'use client'

import dynamic from 'next/dynamic'
import { HoverableCard } from '@/components/shared/hoverable-card'
import { SharedByline, type ShareAttribution } from '@/components/shared/shared-byline'
import { getEffectiveContentLanguage } from '@ts-shared/languages/content-languages'
import { postRouteConfigs } from '@/lib/route-configs'
import { useAuth } from '@/lib/auth/context'
import { isModerationStaff } from '@/lib/auth/account-type'
import type { AgentModeration, AgentModerationElection } from '@/types/agents'
import type { ElectionVote, Post, PostCommunity, PostElection, PostMetrics } from '@/types/posts'
import type { UrlEmbed } from '@/types/api-responses'
import { LinkPostMedia } from './link-post-media'
import { PostCardExperience } from './post-card/post-card-experience'
import { canSharePost } from './shareability'
import { PostCardBadges } from './post-card/post-card-badges'
import { PostCardContent } from './post-card/post-card-content'
import { PostCardImages } from './post-card/post-card-images'
import { PostCardFooter } from './post-card/post-card-footer'
import { HackerNewsReferenceLabel } from '@/components/hacker-news/hacker-news-reference-label'
import { PostCardTitle } from './post-card/post-card-title'
import { useTranslations } from '@/lib/i18n/use-translations'
import { cn } from '@/lib/utils'
import { useReadBookmark } from '@/components/shared/use-read-bookmark'

// ast-grep-ignore: no-dynamic-server-components -- target component has 'use client'
const FollowerShareActions = dynamic(() =>
  import('@/components/shared/follower-share-actions').then(mod => mod.FollowerShareActions),
)

interface PostCardProps extends ShareAttribution {
  /** A comment opens under its root post, whose route only the list may know. */
  commentHref?: string
  attribution?: React.ReactNode
  post: Post
  metrics?: PostMetrics
  election?: PostElection
  html?: string
  moderations?: AgentModeration[]
  moderationElections?: Record<string, AgentModerationElection>
  moderationElectionVotes?: Record<string, ElectionVote>
  electionVote?: ElectionVote
  view?: 'card' | 'compact'
  filterReviewTopicIds?: string[]
  priority?: boolean
  hideDownCount?: boolean
  initialSaved?: boolean
  initialHidden?: boolean
  initialRead?: boolean
  onHide?: (postId: string) => void
  community?: PostCommunity | null
  hideBookmarkActions?: boolean
  linkEmbed?: UrlEmbed
}

export function PostCard({
  commentHref,
  attribution,
  post,
  metrics,
  election,
  html,
  moderations,
  moderationElections,
  moderationElectionVotes,
  electionVote,
  view = 'card',
  filterReviewTopicIds,
  sharedByUser,
  sharedAt,
  shareNote,
  priority,
  hideDownCount = false,
  initialSaved = false,
  initialHidden = false,
  initialRead = false,
  onHide,
  community,
  hideBookmarkActions,
  linkEmbed,
}: PostCardProps) {
  const t = useTranslations()
  const { currentUser } = useAuth()
  const { read } = useReadBookmark('post', post.id, initialRead)
  const currentUserId = currentUser?.id ?? null
  const isStaff = isModerationStaff(currentUser)
  const config = Object.values(postRouteConfigs).find(c => c.postTypes?.includes(post.post_type))
  const routePath = config?.singularPath || 'post'
  const target = { post, routePath, commentHref }
  const shareable =
    canSharePost(post) && currentUserId != null && currentUserId !== post.created_by_id
  const shareActions =
    !hideBookmarkActions && shareable ? (
      <FollowerShareActions
        entityType='post'
        entityId={post.slug ?? post.id}
        ownerUserId={post.created_by_id}
        compact
      />
    ) : null
  const floatingActions = view === 'card' && shareActions
  const compactByline = view === 'compact' && Boolean(attribution || sharedByUser?.username)
  const bylineClass = floatingActions || (compactByline && shareActions) ? 'pr-14' : undefined
  const contentLanguage = getEffectiveContentLanguage({
    declaredLanguage: post.declared_language,
    detectedLanguage: post.lingua_rs_detected_language,
  })
  const canShowContent = post.clearance_status !== 'rejected' || isStaff
  const images = canShowContent && (
    <PostCardImages
      {...target}
      view={view}
      priority={priority}
    />
  )
  const showLinkMedia = post.post_type === 'link' && linkEmbed && canShowContent
  const isLinkArticle = showLinkMedia && linkEmbed.media_type === 'article'
  return (
    <HoverableCard
      className={cn(
        'relative overflow-hidden p-0 [content-visibility:auto] data-[read=true]:bg-muted/30',
        // Mean content heights for mixed text and image posts at 390px. Auto remembers each measured card.
        view === 'compact'
          ? '[contain-intrinsic-size:auto_299px]'
          : '[contain-intrinsic-size:auto_386px]',
      )}
      data-pw='post-card-root'
      data-post-slug={post.slug ?? undefined}
      data-read={read}
    >
      {floatingActions && <div className='absolute right-2 top-2 z-20'>{floatingActions}</div>}
      <div className='flex gap-4 p-4'>
        <div className={cn('min-w-0 flex-1 space-y-3', compactByline && 'relative')}>
          {compactByline && shareActions && (
            <div className='absolute -right-2 -top-2 z-20'>{shareActions}</div>
          )}
          {attribution && <div className={bylineClass}>{attribution}</div>}
          {sharedByUser ? (
            <SharedByline
              sharedByUser={sharedByUser}
              sharedAt={sharedAt}
              shareNote={shareNote}
              className={bylineClass}
            />
          ) : null}
          <PostCardTitle
            {...target}
            ownerUserId={post.created_by_id}
            view={view}
            shareable={shareable}
            hideBookmarkActions={hideBookmarkActions || compactByline}
          />
          <PostCardBadges
            post={post}
            filterReviewTopicIds={filterReviewTopicIds}
            community={community ?? post.community}
          />
          <PostCardContent
            post={post}
            html={html}
            contentLanguage={contentLanguage}
            currentUserId={currentUserId}
            isStaff={isStaff}
          />
          {post.post_type === 'experience' && canShowContent && (
            <PostCardExperience
              post={post}
              t={t}
            />
          )}
          {view === 'card' && images}
          {showLinkMedia && (!isLinkArticle || view !== 'compact') ? (
            <LinkPostMedia
              postId={post.id}
              embed={linkEmbed}
              view='card'
            />
          ) : null}
          <HackerNewsReferenceLabel entityId={post.id} />
          <PostCardFooter
            {...target}
            election={election}
            electionVote={electionVote}
            commentCount={metrics?.count.descendants || 0}
            commentCountCapped={metrics?.count_capped.descendants ?? false}
            hideDownCount={hideDownCount}
            moderations={moderations}
            moderationElections={moderationElections}
            moderationElectionVotes={moderationElectionVotes}
            initialSaved={initialSaved}
            initialHidden={initialHidden}
            onHide={onHide}
            hideBookmarkActions={hideBookmarkActions}
          />
        </div>
        {view === 'compact' && images}
      </div>
    </HoverableCard>
  )
}
