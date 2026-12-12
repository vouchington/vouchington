import { toBuiltInExperienceTemplateKey } from '@ts-shared/experiences/template-labels'
import type { AudienceDefaults, PostFormProps } from './types'
import type { Post } from '@/types/posts'
import {
  prepareDataForVertical,
  type ExperienceTemplateKey,
  type StructuredDataState,
} from '../experience-fields-state'
import type { ReviewTopicEntry } from '../post-form-sections'
import type { Topic } from '@/types/topics'
import type { FinancialProfile } from '@/types/my'

export function getAudienceDefaults({
  post,
  communitySlug,
  communityVisibility,
}: {
  post?: Post
  communitySlug?: string
  communityVisibility?: 'public' | 'private'
}): AudienceDefaults {
  const isCommunityPost = Boolean(communitySlug || post?.community_id)
  const isPrivateCommunityPost = isCommunityPost && communityVisibility === 'private'
  const defaultBroadcast = communityVisibility === 'private' ? 'users' : 'everyone'
  const defaultPrivacy = communityVisibility === 'private' ? 'private' : 'public'
  const initialBroadcast = isPrivateCommunityPost
    ? 'users'
    : isCommunityPost && post?.broadcast && !['everyone', 'users'].includes(post.broadcast)
      ? 'users'
      : (post?.broadcast ?? defaultBroadcast)
  const initialPrivacy =
    isCommunityPost && (isPrivateCommunityPost || initialBroadcast === 'users')
      ? 'private'
      : (post?.privacy ?? defaultPrivacy)

  return {
    initialBroadcast: initialBroadcast,
    initialPrivacy: initialPrivacy,
    isCommunityPost,
    isPrivateCommunityPost,
  }
}

export function toExperienceTopic(
  topic: Pick<Topic, 'id' | 'name' | 'experience_template_key'> &
    Partial<Pick<Topic, 'topic_type'>>,
) {
  return {
    id: topic.id,
    name: topic.name,
    ...(topic.topic_type && { topicType: topic.topic_type }),
    vertical: toBuiltInExperienceTemplateKey(topic.experience_template_key),
  }
}

export function getInitialExperienceTemplateKey({
  post,
  initialExperienceTopic,
  initialExperienceTemplateKey,
}: Pick<PostFormProps, 'post' | 'initialExperienceTopic' | 'initialExperienceTemplateKey'>) {
  if (post) return toBuiltInExperienceTemplateKey(post.experience_template_key)
  return initialExperienceTopic
    ? initialExperienceTopic.vertical
    : (initialExperienceTemplateKey ?? null)
}

export function getInitialStructuredData({
  post,
  initialExperienceTopic,
  initialExperienceTemplateKey,
  userFinancialProfile,
}: {
  post?: Post
  initialExperienceTopic?: ReturnType<typeof toExperienceTopic>
  initialExperienceTemplateKey?: ExperienceTemplateKey
  userFinancialProfile?: FinancialProfile | null
}): StructuredDataState {
  if (post?.structured_data) {
    const base = post.structured_data as StructuredDataState
    if (initialExperienceTopic) {
      return {
        ...base,
        topic_name: initialExperienceTopic.name,
        topic_template_key: initialExperienceTopic.vertical,
      }
    }
    return base
  }
  if (initialExperienceTopic) {
    // Seed the profile defaults the fields already display, so the request carries what the
    // member sees instead of failing on a field that looks filled.
    const selectedTopic = {
      topic_ids: [initialExperienceTopic.id],
      topic_name: initialExperienceTopic.name,
      ...(initialExperienceTopic.topicType && {
        primary_topic_type: initialExperienceTopic.topicType,
      }),
      ...(initialExperienceTopic.vertical && {
        topic_template_key: initialExperienceTopic.vertical,
      }),
    }
    const key = initialExperienceTopic.vertical
    return key === 'credit_card' || key === 'bank_account'
      ? prepareDataForVertical(key, selectedTopic, userFinancialProfile)
      : selectedTopic
  }
  return initialExperienceTemplateKey === 'credit_card' ||
    initialExperienceTemplateKey === 'bank_account'
    ? prepareDataForVertical(initialExperienceTemplateKey, {}, userFinancialProfile)
    : {}
}

export function getInitialReviewTopics({
  post,
  initialReviewTopic,
}: {
  post?: Post
  initialReviewTopic?: { id: string; name: string }
}): ReviewTopicEntry[] {
  if (post?.review_topic_ratings && post.review_topic_ratings.length > 0) {
    return post.review_topic_ratings.map(r => ({
      key: crypto.randomUUID(),
      topicId: r.topic_id,
      topicName:
        r.topic?.name ?? (initialReviewTopic?.id === r.topic_id ? initialReviewTopic.name : ''),
      rating: r.rating,
    }))
  }
  if (initialReviewTopic) {
    return [
      {
        key: crypto.randomUUID(),
        topicId: initialReviewTopic.id,
        topicName: initialReviewTopic.name,
        rating: 0,
      },
    ]
  }
  return [{ key: crypto.randomUUID(), topicId: '', topicName: '', rating: 0 }]
}
