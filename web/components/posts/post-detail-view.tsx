import { PostModerationState, type PinState } from './post-moderation-state'
import type { PostDetailLabels } from './post-detail-labels'
import { Card } from '@/components/ui/card'
import { ProofVerifiedBadge } from './proof-verified-badge'
import type { Post, PostElection, PostCommunity } from '@/types/posts'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import { isReadOnlyCommunityReview } from '@/lib/post-editability'
import { PostDetailActions } from './post-detail-actions'
import { PostDetailMetadata } from './post-detail-metadata'
import type { PostResponseBody } from '@/types/api-responses'
import { PostDetailBody } from './post-detail-body'
import { PostDetailHeading } from './post-detail-heading'
import { PostProofControls } from './post-proof-controls'
import { serializePostProofFacts } from '@ts-shared/utils/post-proof-facts'
import { OpenedReadBookmark } from '@/components/shared/read-bookmark'

export interface PostDetailViewProps {
  post: Post
  election?: PostElection
  existingVoteChoice?: import('@/lib/api/client/elections').ElectionVoteChoice
  html: string
  hideDownCount?: boolean
  initialSubscribed?: boolean
  initialSaved?: boolean
  initialHidden?: boolean
  initialRead?: boolean
  isOwner?: boolean
  isAdmin?: boolean
  currentUserId?: string | null
  labels: PostDetailLabels
  /** True when the viewer is an administrator or moderator — enables the sensitive-media blur gate. */
  isModerator?: boolean
  community?: PostCommunity | null
  isCommunityMod?: boolean
  isPostPinned?: boolean
  pinState?: Promise<PinState>
  linkEmbed?: PostResponseBody['link_embed']
  hideProofControls?: boolean
  /**
   * Set for the author while their post is unpublished or rejected by the community, and for a
   * community moderator reading a removed post: voting, saving and subscribing are refused.
   */
  communityReviewState?: PostResponseBody['community_review_state']
  communityRejectionReason?: PostResponseBody['community_rejection_reason']
}

export function PostDetailView({
  post,
  election,
  existingVoteChoice,
  html,
  hideDownCount = true,
  initialSubscribed,
  initialSaved = false,
  initialHidden = false,
  initialRead,
  isOwner = false,
  isAdmin = false,
  isModerator,
  community,
  isCommunityMod,
  isPostPinned,
  pinState,
  linkEmbed,
  hideProofControls = false,
  communityReviewState,
  communityRejectionReason,
  currentUserId = null,
  labels,
}: PostDetailViewProps) {
  const isReadOnlyReview = isReadOnlyCommunityReview(communityReviewState)
  const authorName =
    post.created_by?.display_account?.name ||
    post.created_by?.username ||
    (post.is_anonymous ? labels.anonymous : labels.unknownAuthor)
  const canDiscussInCommunity =
    !post.community_id &&
    post.post_type !== 'comment' &&
    post.broadcast === 'everyone' &&
    post.privacy === 'public' &&
    post.clearance_status === 'approved' &&
    !post.locked_at

  return (
    <Card
      tabIndex={-1}
      data-read-focus=''
      className='relative p-4'
    >
      <PostDetailHeading
        post={post}
        labels={labels}
        community={community}
        isCommunityMod={isCommunityMod}
        isPostPinned={isPostPinned}
        pinState={pinState}
        isOwner={isOwner}
        isAdmin={isAdmin}
        currentUserId={currentUserId}
        communityReviewState={communityReviewState}
      >
        {post.proof_verified && <ProofVerifiedBadge />}
        <PostModerationState
          pending={
            post.clearance_status === 'rejected' || post.clearance_status === 'in_review'
              ? pinState
              : undefined
          }
          initial={{ isCommunityMod, isPostPinned }}
        >
          {state => (
            <PostDetailBody
              post={post}
              html={html}
              labels={labels}
              isOwner={isOwner}
              isAdmin={isAdmin}
              isModerator={isModerator}
              isCommunityMod={state.isCommunityMod}
              linkEmbed={linkEmbed}
              communityReviewState={communityReviewState}
              communityRejectionReason={communityRejectionReason}
            />
          )}
        </PostModerationState>
        {!hideProofControls &&
          !isReadOnlyReview &&
          post.post_type !== 'comment' &&
          post.post_type !== 'topic_recommendation' &&
          (isOwner || isAdmin) && (
            <PostProofControls
              key={post.id}
              postId={post.id}
              isOwner={isOwner}
              isAdmin={isAdmin}
              renderedProofFacts={isAdmin ? serializePostProofFacts(post) : null}
            />
          )}
        <PostDetailMetadata
          author={post.created_by}
          createdAt={post.created_at}
          bylineLabel={labels.postedBy(authorName)}
          separatorLabel={labels.metadataSeparator}
        />
        {!communityReviewState && (
          <PostDetailActions
            election={
              election
                ? {
                    id: election.id,
                    votesCountUp: election.votes_count_up ?? 0,
                    votesCountDown: election.votes_count_down ?? 0,
                  }
                : undefined
            }
            existingVoteChoice={existingVoteChoice}
            hideDownCount={hideDownCount}
            post={{
              id: post.id,
              postType: post.post_type,
              canDiscussInCommunity,
              discussionSource: canDiscussInCommunity
                ? {
                    title: post.title,
                    canonicalPath: getCanonicalPostPath(post),
                  }
                : undefined,
            }}
            initialSubscribed={initialSubscribed}
            initialSaved={initialSaved}
            initialHidden={initialHidden}
            readAction={
              initialRead !== undefined && (
                <OpenedReadBookmark
                  type='post'
                  id={post.id}
                  initialRead={initialRead}
                />
              )
            }
          />
        )}
      </PostDetailHeading>
    </Card>
  )
}
