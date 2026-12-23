import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { requestLoginHref } from '@/lib/auth/request-login-href'
import {
  getCommunity,
  getPost,
  getMyExperienceSubjects,
  getMyFinancialProfile,
  getTopic,
} from '@/lib/api/server'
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
  const [t, user] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!user) redirect(await requestLoginHref())

  const postData = await getPost(id)
  if (!postData) notFound()

  const post = postData.post
  if (!post || post.post_type !== postType) notFound()
  const slug = getPostSlugFromType(postType)
  if (user.id !== post.created_by_id && !user.roles.includes('administrator')) {
    redirect(`/${slug}/${id}`)
  }

  const canManageExperienceProfile = postType === 'experience' && user.id === post.created_by_id
  const experienceProfileSubject = postData.experience_subject ?? null
  const financialProfileData =
    canManageExperienceProfile && experienceProfileSubject
      ? await getMyFinancialProfile({
          subjectIndividualId: experienceProfileSubject.individual_id,
        })
          .then(data => ({ data, failed: false }))
          .catch(() => ({ data: null, failed: true }))
      : { data: null, failed: false }

  const experienceTopicId =
    postType === 'experience'
      ? (
          (post.structured_data as Record<string, unknown> | null)?.topic_ids as
            | string[]
            | undefined
        )?.[0]
      : undefined

  const [communityData, experienceTopicData, experienceSubjectOptions] = await Promise.all([
    post.community_id ? getCommunity(post.community_id) : Promise.resolve(null),
    experienceTopicId ? getTopic(experienceTopicId).catch(() => null) : Promise.resolve(null),
    canManageExperienceProfile && experienceProfileSubject && !experienceProfileSubject.is_self
      ? getMyExperienceSubjects()
          .then(page => page.results)
          .catch(() => [])
      : undefined,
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
  const { initialReviewExperiences, initialReviewExperienceCount } = reviewExperienceState(
    postData,
    user.id === post.created_by_id,
  )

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
          userFinancialProfile={financialProfileData.data?.financial_profile ?? null}
          initialFinancialProfileLoadFailed={financialProfileData.failed}
          currentUserId={user.id}
          currentUserName={user.username ?? undefined}
          canManageExperienceProfile={canManageExperienceProfile}
          experienceSubjectOptions={experienceSubjectOptions}
          experienceProfileSubject={experienceProfileSubject}
          communityVisibility={communityData?.community.visibility}
          initialExperienceTopic={initialExperienceTopic}
          initialReviewExperiences={initialReviewExperiences}
          initialReviewExperienceCount={initialReviewExperienceCount}
          initialDiscussionCategories={initialDiscussionCategories}
        />
      ) : null}
    </EditPostPageBody>
  )
}

function reviewExperienceState(
  postData: NonNullable<Awaited<ReturnType<typeof getPost>>>,
  isAuthor: boolean,
) {
  const { post } = postData
  const linkedExperiences = postData.review_editable_linked_experiences ?? []
  const otherAnonymityExperiences = postData.review_other_anonymity_experiences ?? []
  const initialReviewExperiences =
    isAuthor && post.post_type === 'review'
      ? {
          anonymous: post.is_anonymous ? linkedExperiences : otherAnonymityExperiences,
          named: post.is_anonymous ? otherAnonymityExperiences : linkedExperiences,
        }
      : undefined

  return {
    initialReviewExperiences,
    initialReviewExperienceCount:
      postData.review_saved_experience_link_count ??
      linkedExperiences.length + otherAnonymityExperiences.length,
  }
}
