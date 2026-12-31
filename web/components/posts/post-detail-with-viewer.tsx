import type { PinState } from './post-moderation-state'
import { isModerationStaff } from '@/lib/auth/account-type'
import type { Translator } from '@ts-shared/ui-messages'
import type { PostResponseBody } from '@/types/api-responses'
import type { Post, PostCommunity, PostElection } from '@/types/posts'
import { getPostDetailLabels } from './post-detail-labels'
import { PostDetailView } from './post-detail-view'

export interface PostDetailProps {
  post: Post
  election?: PostElection
  existingVoteChoice?: import('@/lib/api/client/elections').ElectionVoteChoice
  html: string
  hideDownCount?: boolean
  initialSubscribed?: boolean
  initialSaved?: boolean
  initialHidden?: boolean
  initialRead?: boolean
  community?: PostCommunity | null
  isCommunityMod?: boolean
  isPostPinned?: boolean
  pinState?: Promise<PinState>
  linkEmbed?: PostResponseBody['link_embed']
  hideProofControls?: boolean
  communityReviewState?: PostResponseBody['community_review_state']
  communityRejectionReason?: PostResponseBody['community_rejection_reason']
}

interface PostDetailViewer {
  id: string
  roles: readonly string[]
}

interface PostDetailWithViewerProps extends PostDetailProps {
  hideDownCount: boolean
  initialSaved: boolean
  initialHidden: boolean
  currentUser: PostDetailViewer | null
  t: Translator
}

export function PostDetailWithViewer({
  post,
  election,
  existingVoteChoice,
  html,
  hideDownCount,
  initialSubscribed,
  initialSaved,
  initialHidden,
  initialRead,
  community,
  isCommunityMod,
  isPostPinned,
  pinState,
  linkEmbed,
  hideProofControls,
  communityReviewState,
  communityRejectionReason,
  currentUser,
  t,
}: PostDetailWithViewerProps) {
  return (
    <PostDetailView
      post={post}
      election={election}
      existingVoteChoice={existingVoteChoice}
      html={html}
      hideDownCount={hideDownCount}
      initialSubscribed={initialSubscribed}
      initialSaved={initialSaved}
      initialHidden={initialHidden}
      initialRead={initialRead}
      isOwner={currentUser?.id != null && currentUser.id === post.created_by_id}
      isAdmin={currentUser?.roles.includes('administrator') ?? false}
      isModerator={isModerationStaff(currentUser) || isCommunityMod === true}
      currentUserId={currentUser?.id ?? null}
      labels={getPostDetailLabels(post, t)}
      community={community}
      isCommunityMod={isCommunityMod}
      isPostPinned={isPostPinned}
      pinState={pinState}
      linkEmbed={linkEmbed}
      hideProofControls={hideProofControls}
      communityReviewState={communityReviewState}
      communityRejectionReason={communityRejectionReason}
    />
  )
}
