import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getCommunity, getPost, getMyFinancialProfile, getTopic } from '@/lib/api/server'
import { PostForm } from '@/components/posts/post-form'
import { EditPostPageBody } from './edit-post-page-body'
import { getPostSlugFromType } from '@/lib/route-configs'
import { toExperienceTopic } from './post-form/initial-state'
import { isPlatformAccount } from '@/lib/auth/account-type'
import { getTranslations } from '@/lib/i18n/get-translations'

interface Props {
  id: string
  postType: 'discussion' | 'review' | 'experience' | 'article' | 'blog_post'
  title: string
}

export async function EditPostPage({ id, postType, title }: Props) {
  const t = await getTranslations()
  const user = await getCurrentUser()
  if (!user) redirect('/login')

  const [postData, financialProfileData] = await Promise.all([
    getPost(id),
    postType === 'experience' ? getMyFinancialProfile().catch(() => null) : Promise.resolve(null),
  ])
  if (!postData) notFound()

  const post = postData.post
  if (!post || post.post_type !== postType) notFound()
  const slug = getPostSlugFromType(postType)
  if (user.id !== post.created_by_id && !user.roles.includes('administrator')) {
    redirect(`/${slug}/${id}`)
  }

  const experienceTopicId =
    postType === 'experience'
      ? (
          (post.structured_data as Record<string, unknown> | null)?.topic_ids as
            | string[]
            | undefined
        )?.[0]
      : undefined

  const [communityData, experienceTopicData] = await Promise.all([
    post.community_id ? getCommunity(post.community_id) : Promise.resolve(null),
    experienceTopicId ? getTopic(experienceTopicId).catch(() => null) : Promise.resolve(null),
  ])
  const initialExperienceTopic = experienceTopicData
    ? toExperienceTopic(experienceTopicData.topic)
    : undefined
  const isOfficialConsumerTrustPost =
    isPlatformAccount(user) && (postType === 'review' || postType === 'experience')
  const initialDiscussionCategories =
    postType === 'discussion'
      ? (post.post_explicit_categories ?? []).map(category =>
          category.type === 'topic'
            ? { id: category.topic_id, name: category.topic_name }
            : { id: '', name: '', hashtag: category.hashtag },
        )
      : undefined

  const officialGateMessage = isOfficialConsumerTrustPost
    ? t('extracted.posts.editPostPage.officialAccountsCannotEditCommunityReviews_1a312816')
    : null
  const linkedExperiences = postData.review_editable_linked_experiences ?? []
  const otherAnonymityExperiences = postData.review_other_anonymity_experiences ?? []
  const initialReviewExperiences =
    postType === 'review' && user.id === post.created_by_id
      ? {
          anonymous: post.is_anonymous ? linkedExperiences : otherAnonymityExperiences,
          named: post.is_anonymous ? otherAnonymityExperiences : linkedExperiences,
        }
      : undefined

  return (
    <EditPostPageBody
      title={title}
      officialGateMessage={officialGateMessage}
    >
      {officialGateMessage == null ? (
        <PostForm
          postType={postType}
          post={post}
          isAdmin={user.roles.includes('administrator')}
          userFinancialProfile={financialProfileData?.financial_profile ?? null}
          communityVisibility={communityData?.community.visibility}
          initialExperienceTopic={initialExperienceTopic}
          initialReviewExperiences={initialReviewExperiences}
          initialReviewExperienceCount={
            postData.review_saved_experience_link_count ??
            linkedExperiences.length + otherAnonymityExperiences.length
          }
          initialDiscussionCategories={initialDiscussionCategories}
        />
      ) : null}
    </EditPostPageBody>
  )
}
