import { isModerationStaff } from '@/lib/auth/account-type'
import type { Translator } from '@ts-shared/ui-messages'
import type { PostResponseBody } from '@/types/api-responses'
import type { Post, PostCommunity, PostElection, PostType } from '@/types/posts'
import { PostDetailView } from './post-detail-view'

const postTypeKeys: Record<PostType, string> = {
  article: 'shared.postType.article',
  blog_post: 'shared.postType.blogPost',
  comment: 'shared.postType.comment',
  discussion: 'shared.postType.discussion',
  experience: 'shared.postType.experience',
  link: 'shared.postType.link',
  review: 'shared.postType.review',
  story: 'shared.postType.story',
  topic_recommendation: 'shared.postType.topicRecommendation',
}

export interface PostDetailProps {
  post: Post
  election?: PostElection
  existingVoteChoice?: import('@/lib/api/client/elections').ElectionVoteChoice
  html: string
  hideDownCount?: boolean
  initialSubscribed?: boolean
  initialSaved?: boolean
  initialHidden?: boolean
  community?: PostCommunity | null
  isCommunityMod?: boolean
  isPostPinned?: boolean
  linkEmbed?: PostResponseBody['link_embed']
  hideProofControls?: boolean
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
  community,
  isCommunityMod,
  isPostPinned,
  linkEmbed,
  hideProofControls,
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
      isOwner={currentUser?.id != null && currentUser.id === post.created_by_id}
      isAdmin={currentUser?.roles.includes('administrator') ?? false}
      isModerator={isModerationStaff(currentUser) || isCommunityMod === true}
      currentUserId={currentUser?.id ?? null}
      labels={{
        underReview: t('extracted.posts.postDetail.underReview_9e8a3b64'),
        badges: {
          postType: t(postTypeKeys[post.post_type]),
          private: t('extracted.posts.postDetailBadges.private_c63eb672'),
          locked: t('extracted.posts.postDetailBadges.locked_a424e33d'),
          followers: t('extracted.posts.postDetailBadges.followers_a145ab34'),
          signedIn: t('extracted.posts.postDetailBadges.signedIn_f44ee573'),
          mutual: t('extracted.posts.postDetailBadges.mutual_1f363d20'),
        },
        ratingAriaLabel: (name, rating) =>
          t('extracted.posts.postDetailBadges.nameRatingOutOf5Stars_0af58dda', {
            name,
            rating,
          }),
        postedBy: authorName =>
          t('extracted.posts.postDetailMetadata.postedByAuthorname_425d3980', { authorName }),
        metadataSeparator: t('extracted.posts.postDetailMetadata.text_4f8865ab'),
        experience: {
          creditCard: t('extracted.posts.experienceDetail.creditCardExperience_7ab2e7d7'),
          bankAccount: t('extracted.posts.experienceDetail.bankAccountExperience_06847f5e'),
        },
      }}
      community={community}
      isCommunityMod={isCommunityMod}
      isPostPinned={isPostPinned}
      linkEmbed={linkEmbed}
      hideProofControls={hideProofControls}
    />
  )
}
