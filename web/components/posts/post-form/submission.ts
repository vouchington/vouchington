import type { Translator } from '@ts-shared/ui-messages'
import { toast } from 'sonner'
import {
  createCommunityPost,
  createPost,
  type setPostImages,
  updatePost,
} from '@/lib/api/client/post-mutations'
import type { PostMutationResponseBody } from '@/types/api-responses'
import type { Post, PostBroadcast, PostPrivacy, PostType } from '@/types/posts'
import type { StructuredDataState, ExperienceTemplateKey } from '../experience-fields-state'
import type { ReviewTopicEntry } from '../post-form-sections'
import type { ImageEntry } from '../post-form-images-fieldset'
import { syncImages } from './image-state'
import { linkRelatedUrls } from './related-url-links'
import { addApprovedExperienceToProfile, updateProfileFromStructuredData } from './profile-sync'
import { syncReviewRatings } from './rating-sync'
import { getPostStructuredData, hasExperienceSubmissionChanged } from './structured-data'
import type { RelatedUrl } from './types'
import type { FinancialProfile } from '@/types/my'
import { getPostImageUpdateFailureMessage } from '@/lib/api/image-placement-limit'

export interface SubmitPostInput {
  addApprovedCard?: boolean
  initialAudience: { broadcast: PostBroadcast; privacy: PostPrivacy; isAnonymous: boolean }
  broadcast: PostBroadcast
  /** Cloudflare Turnstile token; required by the backend when creating (not editing) a post. */
  cfTurnstileResponse?: string
  /** reCAPTCHA Enterprise v3 token (action `create_post`); optional, fail-soft. */
  recaptchaToken?: string
  communityId?: string
  communitySlug?: string
  contentLocked: boolean
  experienceTemplateKey: ExperienceTemplateKey | null
  followUpToPostId?: string
  discussionCategories: Array<{ topicId: string; hashtag: string }>
  discussionCategoriesChanged?: boolean
  hpPhone: string
  hpWebsite: string
  images: ImageEntry[]
  initialRelatedUrls: RelatedUrl[]
  isAnonymous: boolean
  isEdit: boolean
  language: string | null
  markdown: string
  post?: Post
  postType: PostType
  privacy: PostPrivacy
  reviewTopics: ReviewTopicEntry[]
  reviewExperienceIds?: string[]
  saveToProfile: boolean
  slug?: string
  structuredData: StructuredDataState
  title: string
  userFinancialProfile?: FinancialProfile | null
  subjectIndividualId?: string
}

export class PostSavedWithRatingError extends Error {
  readonly saved: Post

  constructor(saved: Post, cause: unknown) {
    super('Post saved, but some rating changes may not have saved.', { cause })
    this.saved = saved
  }
}

export interface SubmitPostResult {
  post: Post
  communityPostReview?: PostMutationResponseBody['community_post_review']
}

export async function submitPost(input: SubmitPostInput, t: Translator): Promise<SubmitPostResult> {
  const uploadedImages = input.images.map(img => ({
    image_id: img.image_id,
    order_index: img.order_index,
    caption: img.caption.trim(),
  }))
  const result = input.isEdit
    ? await updateExistingPost(input, uploadedImages, t)
    : await createNewPost(input, uploadedImages)

  if (input.postType === 'experience' && input.saveToProfile) {
    const { structuredData, userFinancialProfile } = input
    await updateProfileFromStructuredData(structuredData, userFinancialProfile, result.post.id, t)
  }
  if (input.postType === 'experience' && !input.isEdit && input.addApprovedCard) {
    await addApprovedExperienceToProfile(result.post.id, t)
  }
  return result
}

async function updateExistingPost(
  input: SubmitPostInput,
  uploadedImages: Parameters<typeof setPostImages>[1],
  t: Translator,
): Promise<SubmitPostResult> {
  const post = input.post!
  const categories = serializeDiscussionCategories(input.discussionCategories)
  const { post: saved } = await updatePost(post.id, {
    ...(input.contentLocked ? {} : { title: input.title, markdown: input.markdown }),
    ...(input.postType !== 'comment' &&
      input.broadcast !== input.initialAudience.broadcast && { broadcast: input.broadcast }),
    ...(input.postType !== 'comment' &&
      input.privacy !== input.initialAudience.privacy && { privacy: input.privacy }),
    ...(input.slug !== undefined && input.slug.trim() !== '' && { slug: input.slug.trim() }),
    ...(input.isAnonymous !== input.initialAudience.isAnonymous && {
      is_anonymous: input.isAnonymous,
    }),
    review_experience_ids: input.reviewExperienceIds,
    ...(input.postType === 'discussion' &&
      !input.contentLocked &&
      (input.discussionCategoriesChanged ?? true) && { categories }),
    ...(input.postType === 'experience' &&
      !input.contentLocked &&
      hasExperienceSubmissionChanged(input, post) && {
        experience_template_key: input.experienceTemplateKey,
        structured_data: getPostStructuredData(input, input.userFinancialProfile?.currency),
      }),
  })

  if (input.postType === 'review') {
    try {
      await syncReviewRatings(saved, post, input.reviewTopics)
    } catch (err) {
      throw new PostSavedWithRatingError(saved, err)
    }
  }
  await syncImages(saved, post, uploadedImages).catch((err: unknown) => {
    toast.error(getPostImageUpdateFailureMessage(err, t, t('shared.postImageUpdateLimit')))
  })
  return { post: saved }
}

async function createNewPost(
  input: SubmitPostInput,
  uploadedImages: Parameters<typeof setPostImages>[1],
): Promise<SubmitPostResult> {
  const categories = serializeDiscussionCategories(input.discussionCategories)
  const createInput = {
    post_type: input.postType,
    title: input.title,
    markdown: input.markdown,
    ...(input.slug !== undefined && input.slug.trim() !== '' && { slug: input.slug.trim() }),
    ...(input.postType === 'review' && {
      review_topic_ratings: input.reviewTopics.map(t => ({
        topic_id: t.topicId,
        rating: t.rating,
      })),
    }),
    ...(input.postType === 'discussion' && { categories }),
    ...(input.postType !== 'comment' && { broadcast: input.broadcast, privacy: input.privacy }),
    is_anonymous: input.isAnonymous,
    ...(uploadedImages.length > 0 && { images: uploadedImages }),
    ...(input.postType === 'experience' && {
      experience_template_key: input.experienceTemplateKey,
      ...(input.followUpToPostId && { follow_up_to_post_id: input.followUpToPostId }),
      structured_data: getPostStructuredData(input),
      ...(input.subjectIndividualId && { subject_individual_id: input.subjectIndividualId }),
    }),
    review_experience_ids: input.reviewExperienceIds,
    hp_website: input.hpWebsite,
    hp_phone: input.hpPhone,
    cf_turnstile_response: input.cfTurnstileResponse,
    recaptcha_token: input.recaptchaToken,
    declared_language: input.language,
  }
  let response
  if (input.communitySlug) {
    if (!input.communityId) throw new Error('Community posts require a community ID')
    response = await createCommunityPost(input.communitySlug, {
      ...createInput,
      community_id: input.communityId,
    })
  } else {
    response = await createPost(createInput)
  }
  await linkRelatedUrls(response.post, input.initialRelatedUrls)
  return { post: response.post, communityPostReview: response.community_post_review }
}

function serializeDiscussionCategories(
  categories: SubmitPostInput['discussionCategories'],
): Array<{ type: 'topic'; topic_id: string } | { type: 'hashtag'; hashtag: string }> {
  const serialized: Array<
    { type: 'topic'; topic_id: string } | { type: 'hashtag'; hashtag: string }
  > = []
  for (const category of categories) {
    if (category.topicId) {
      serialized.push({ type: 'topic', topic_id: category.topicId })
      continue
    }
    const hashtag = category.hashtag.trim()
    if (hashtag) serialized.push({ type: 'hashtag', hashtag })
  }
  return serialized
}
