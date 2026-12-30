import type { Translator } from '@ts-shared/ui-messages'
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
import { getPostStructuredData, hasExperienceSubmissionChanged } from './structured-data'
import type { RelatedUrl } from './types'
import type { FinancialProfile } from '@/types/my'

export interface SubmitPostInput {
  addApprovedCard?: boolean
  audienceEdited: boolean
  anonymityEdited: boolean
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
  onContentSaved: (slug?: string) => void
  originalImages: NonNullable<Post['images']>
  initialRelatedUrls: RelatedUrl[]
  isAnonymous: boolean
  isEdit: boolean
  language: string | null
  markdown: string
  post?: Post
  postType: PostType
  privacy: PostPrivacy
  reviewTopics: ReviewTopicEntry[]
  saveRatings: (postId: string) => Promise<void>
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
    ? await updateExistingPost(input)
    : await createNewPost(input, uploadedImages)

  try {
    if (input.isEdit) await syncImages(result.post, input.originalImages, uploadedImages, t)
  } finally {
    // The experience was saved even if another editor changed the photos.
    if (input.postType === 'experience' && input.saveToProfile) {
      const { structuredData, userFinancialProfile } = input
      await updateProfileFromStructuredData(structuredData, userFinancialProfile, result.post.id, t)
    }
  }
  if (input.postType === 'experience' && !input.isEdit && input.addApprovedCard) {
    await addApprovedExperienceToProfile(result.post.id, t)
  }
  return result
}

async function updateExistingPost(input: SubmitPostInput): Promise<SubmitPostResult> {
  const post = input.post!
  const categories = serializeDiscussionCategories(input.discussionCategories)
  const { post: saved } = await updatePost(post.id, {
    ...(!input.contentLocked && input.title !== (post.title ?? '') && { title: input.title }),
    ...(!input.contentLocked &&
      input.markdown !== (post.markdown ?? '') && { markdown: input.markdown }),
    ...(input.postType !== 'comment' &&
      input.audienceEdited && {
        broadcast: input.broadcast,
        privacy: input.privacy,
      }),
    ...(input.slug !== undefined && input.slug.trim() !== '' && { slug: input.slug.trim() }),
    ...(input.anonymityEdited && {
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

  input.onContentSaved(input.slug)
  if (input.postType === 'review') {
    try {
      await input.saveRatings(saved.id)
    } catch (err) {
      throw new PostSavedWithRatingError(saved, err)
    }
  }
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

type CategoryInput = { type: 'topic'; topic_id: string } | { type: 'hashtag'; hashtag: string }
function serializeDiscussionCategories(
  categories: SubmitPostInput['discussionCategories'],
): CategoryInput[] {
  const serialized: CategoryInput[] = []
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
