import { PostModerationState, type PinState } from './post-moderation-state'
import { humanizePostType } from '@ts-shared/utils/format'
import { Card } from '@/components/ui/card'
import { ProofVerifiedBadge } from './proof-verified-badge'
import type { Post, PostElection, PostCommunity } from '@/types/posts'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import { PostDetailActions } from './post-detail-actions'
import type { PostDetailBadgeLabels } from './post-detail-badges'
import { PostDetailMetadata } from './post-detail-metadata'
import type { PostResponseBody } from '@/types/api-responses'
import { PostDetailBody } from './post-detail-body'
import { PostDetailHeading } from './post-detail-heading'
import { PostProofControls } from './post-proof-controls'
import { serializePostProofFacts } from '@ts-shared/utils/post-proof-facts'

export interface PostDetailViewProps {
  post: Post
  election?: PostElection
  existingVoteChoice?: import('@/lib/api/client/elections').ElectionVoteChoice
  html: string
  hideDownCount?: boolean
  initialSubscribed?: boolean
  initialSaved?: boolean
  initialHidden?: boolean
  isOwner?: boolean
  isAdmin?: boolean
  currentUserId?: string | null
  labels?: {
    untitled: string
    underReview: string
    badges: PostDetailBadgeLabels
    ratingAriaLabel: (name: string, rating: number) => string
    postedBy: (authorName: string) => string
    metadataSeparator: string
    experience: { creditCard: string; bankAccount: string }
  }
  /** True when the viewer is an administrator or moderator — enables the sensitive-media blur gate. */
  isModerator?: boolean
  community?: PostCommunity | null
  isCommunityMod?: boolean
  isPostPinned?: boolean
  pinState?: Promise<PinState>
  linkEmbed?: PostResponseBody['link_embed']
  hideProofControls?: boolean
}

function defaultPostDetailLabels(post: Post): NonNullable<PostDetailViewProps['labels']> {
  return {
    untitled: humanizePostType(post.post_type),
    underReview: 'Under review',
    badges: {
      postType: humanizePostType(post.post_type),
      private: 'Private',
      locked: 'Locked',
      followers: 'Followers',
      signedIn: 'Signed In',
      mutual: 'Mutual',
    },
    ratingAriaLabel: (name, rating) => `${name}: ${rating} out of 5 stars`,
    postedBy: authorName => `Posted by ${authorName}`,
    metadataSeparator: '•',
    experience: { creditCard: 'Credit card experience', bankAccount: 'Bank account experience' },
  }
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
  isOwner = false,
  isAdmin = false,
  isModerator,
  community,
  isCommunityMod,
  isPostPinned,
  pinState,
  linkEmbed,
  hideProofControls = false,
  currentUserId = null,
  labels = defaultPostDetailLabels(post),
}: PostDetailViewProps) {
  const authorName =
    post.created_by?.display_account?.name ||
    post.created_by?.username ||
    (post.is_anonymous ? 'Anonymous' : 'Unknown')
  const canDiscussInCommunity =
    !post.community_id &&
    post.post_type !== 'comment' &&
    post.broadcast === 'everyone' &&
    post.privacy === 'public' &&
    post.clearance_status === 'approved' &&
    !post.locked_at

  return (
    <Card className='relative p-4'>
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
            />
          )}
        </PostModerationState>
        {!hideProofControls &&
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
        />
      </PostDetailHeading>
    </Card>
  )
}
