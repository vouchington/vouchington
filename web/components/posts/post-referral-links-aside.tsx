import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getPrioritizedReferralLinks } from '@/lib/api/server'
import { ReferralLinksAsideContent } from '@/components/referral-links/referral-links-aside-content'
import { ReferralLinksAsideStreaming } from '@/components/referral-links/referral-links-aside-streaming'
import { renderAuthGatedStreaming } from '@/components/tags/render-auth-gated-streaming'
import { getTopicTypeSlug } from '@/types/topics'
import type { Post } from '@/types/posts'

interface PostReferralLinksAsideProps {
  post: Post
}

export async function PostReferralLinksAside({ post }: PostReferralLinksAsideProps) {
  const topics =
    post.post_type === 'experience'
      ? (post.experience_referral_topics ?? [])
      : post.post_type === 'review'
        ? (post.review_topic_ratings ?? []).flatMap(rating => (rating.topic ? [rating.topic] : []))
        : []

  // Find the first topic that has a referral program
  let referralProgramId: string | null = null
  let topicId: string | null = null
  let topicSlug: string | null = null
  let topicType: string | null = null

  for (const topic of topics) {
    if (topic.topic_type === 'referral_program') {
      referralProgramId = topic.id
      topicId = topic.id
      topicSlug = topic.slug
      topicType = getTopicTypeSlug(topic.topic_type)
      break
    }
    if (topic.referral_program_id) {
      referralProgramId = topic.referral_program_id
      topicId = topic.referral_program_id
      topicSlug = topic.referral_program_slug ?? null
      topicType = getTopicTypeSlug('referral_program')
      break
    }
  }

  if (!referralProgramId || !topicId || !topicType) return null

  const responsePromise = getPrioritizedReferralLinks(referralProgramId)
  const currentUser = await getCurrentUser()

  return renderAuthGatedStreaming({
    optional: true,
    suspense: 'parent',
    isAuthenticated: currentUser !== null,
    dataPromise: responsePromise,
    renderLoggedOut: response => (
      <ReferralLinksAsideContent
        topicId={topicId}
        topicSlug={topicSlug}
        topicType={topicType}
        response={response}
      />
    ),
    renderStreaming: (
      <ReferralLinksAsideStreaming
        topicId={topicId}
        topicSlug={topicSlug}
        topicType={topicType}
        responsePromise={responsePromise}
      />
    ),
  })
}
