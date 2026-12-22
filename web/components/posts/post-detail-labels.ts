import type { Translator } from '@ts-shared/ui-messages'
import type { Post } from '@/types/posts'
import { untitledPost } from './post-card/untitled-post'
import type { PostDetailBadgeLabels } from './post-detail-badges'
import { postTypeKeys } from './post-type-keys'

export interface PostDetailLabels {
  anonymous: string
  unknownAuthor: string
  untitled: string
  underReview: string
  badges: PostDetailBadgeLabels
  ratingAriaLabel: (name: string, rating: number) => string
  postedBy: (authorName: string) => string
  metadataSeparator: string
  experience: { creditCard: string; bankAccount: string }
}

export function getPostDetailLabels(
  post: Pick<Post, 'post_type'>,
  t: Translator,
): PostDetailLabels {
  return {
    anonymous: t('extracted.comments.commentPermalink.anonymous_e7a8aa2d'),
    unknownAuthor: t('extracted.cardsManager.cardRow.unknown_b764cdc0'),
    untitled: t(untitledPost[post.post_type]),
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
  }
}
