import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PostDetailWithViewer, type PostDetailProps } from './post-detail-with-viewer'

export async function PostDetail({
  post,
  election,
  existingVoteChoice,
  html,
  hideDownCount = true,
  initialSubscribed,
  initialSaved = false,
  initialHidden = false,
  initialRead,
  community,
  isCommunityMod,
  isPostPinned,
  pinState,
  linkEmbed,
  hideProofControls,
  communityReviewState,
  communityRejectionReason,
}: PostDetailProps) {
  const [currentUser, t] = await Promise.all([getCurrentUser(), getTranslations()])
  return (
    <PostDetailWithViewer
      post={post}
      election={election}
      existingVoteChoice={existingVoteChoice}
      html={html}
      hideDownCount={hideDownCount}
      initialSubscribed={initialSubscribed}
      initialSaved={initialSaved}
      initialHidden={initialHidden}
      initialRead={initialRead}
      community={community}
      isCommunityMod={isCommunityMod}
      isPostPinned={isPostPinned}
      pinState={pinState}
      linkEmbed={linkEmbed}
      hideProofControls={hideProofControls}
      communityReviewState={communityReviewState}
      communityRejectionReason={communityRejectionReason}
      currentUser={currentUser}
      t={t}
    />
  )
}
