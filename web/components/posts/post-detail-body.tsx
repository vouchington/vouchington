import { Badge } from '@/components/ui/badge'
import { MARKDOWN_CONTENT_FEATURES_RICH_EAGER } from '@/components/shared/markdown-content-features'
import { MarkdownContent } from '@/components/shared/markdown-content'
import { PostImage } from '@/components/shared/post-image'
import type { ExperienceTemplateKey } from '@voucha/types/entities/experience'
import type { Post } from '@/types/posts'
import type { PostResponseBody } from '@/types/api-responses'
import {
  CommunityReviewNotice,
  type CommunityReviewState,
} from '@/components/moderation/notices/community-review-notice'
import { ContentPendingReviewNotice } from '@/components/moderation/notices/content-pending-review-notice'
import { ContentRemovedNotice } from '@/components/moderation/notices/content-removed-notice'
import { ContentUnavailableNotice } from '@/components/moderation/notices/content-unavailable-notice'
import { ExperienceDetail } from './experience-detail'
import { LinkPostMedia } from './link-post-media'
import { PostDetailImages } from './post-detail-images'
import { getPostDetailTitle } from './post-detail-title'

export function PostDetailBody({
  post,
  html,
  labels,
  isOwner,
  isAdmin,
  isModerator,
  isCommunityMod,
  linkEmbed,
  communityReviewState,
  communityRejectionReason,
}: {
  post: Post
  html: string
  labels: {
    untitled: string
    underReview: string
  }
  isOwner: boolean
  isAdmin: boolean
  isModerator?: boolean
  isCommunityMod?: boolean
  linkEmbed?: PostResponseBody['link_embed']
  communityReviewState?: CommunityReviewState
  communityRejectionReason?: PostResponseBody['community_rejection_reason']
}) {
  const { heading, contentLanguage } = getPostDetailTitle(post, labels.untitled)
  const isRejected = post.clearance_status === 'rejected'
  const isPendingReview =
    post.clearance_status === 'pending' || post.clearance_status === 'in_review'
  const isStaffViewer = isAdmin || !!isModerator || isCommunityMod === true

  return (
    <>
      {communityReviewState ? (
        <CommunityReviewNotice
          state={communityReviewState}
          rejectionReason={communityRejectionReason}
        />
      ) : (
        isPendingReview && isOwner && <ContentPendingReviewNotice />
      )}
      {/* Experience details */}
      {post.post_type === 'experience' && (!isRejected || isStaffViewer) && (
        <ExperienceDetail
          templateKey={(post.experience_template_key ?? null) as ExperienceTemplateKey | null}
          structuredData={post.structured_data}
        />
      )}

      {(!isRejected || isStaffViewer) && (
        <PostDetailImages
          heading={heading}
          isModerator={isStaffViewer}
          isSensitive={
            post.clearance_status === 'rejected' || post.clearance_status === 'in_review'
          }
          postId={post.id}
          images={(post.images ?? []).map(image => ({
            imageId: image.image_id,
            placementId: image.placement_id,
            placementRevision: image.placement_revision,
            caption: image.caption,
          }))}
          thumbnails={(post.images ?? []).map((image, index) => (
            <PostImage
              key={image.image_id}
              imageId={image.image_id}
              placement={{ id: image.placement_id, revision: image.placement_revision }}
              width={1200}
              height={1200}
              alt={image.caption || heading}
              className='max-h-[60vh] w-auto rounded-md object-contain'
              priority={index === 0}
            />
          ))}
        />
      )}

      {/* Link post embed */}
      {post.post_type === 'link' && linkEmbed && (!isRejected || isStaffViewer) && (
        <LinkPostMedia
          postId={post.id}
          embed={linkEmbed}
          view='detail'
        />
      )}

      <div data-pw='post-detail-content'>
        {isRejected ? (
          isOwner ? (
            <ContentRemovedNotice reason={post.clearance_reason} />
          ) : isStaffViewer ? (
            <>
              <Badge
                variant='secondary'
                className='mb-2 text-xs'
                data-pw='post-detail-review-badge'
              >
                {labels.underReview}
              </Badge>
              <MarkdownContent
                html={html}
                className='post-body prose prose-sm max-w-none dark:prose-invert'
                features={MARKDOWN_CONTENT_FEATURES_RICH_EAGER}
                lang={contentLanguage}
              />
            </>
          ) : (
            <ContentUnavailableNotice />
          )
        ) : (
          <MarkdownContent
            html={html}
            className='post-body prose prose-sm max-w-none dark:prose-invert'
            features={MARKDOWN_CONTENT_FEATURES_RICH_EAGER}
            lang={contentLanguage}
          />
        )}
      </div>
    </>
  )
}
