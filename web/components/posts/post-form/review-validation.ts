import type { Translator } from '@ts-shared/ui-messages'
import { toast } from 'sonner'
import type { PostType } from '@/types/posts'
import type { DiscussionCategoryEntry } from '../discussion-fields'
import type { ReviewTopicEntry } from '../post-form-sections'
import {
  POST_TITLE_MAX_LENGTH,
  codePointLength,
  REVIEW_MIN_CHARACTERS,
  REVIEW_MIN_SENTENCES,
  REVIEW_MIN_WORDS,
} from '@ts-shared/utils/validation-core'

export function validatePostForm({
  t,
  isSubmitting,
  isUploading,
  title,
  titleLimitMessage,
  markdownLimitMessage,
  markdown,
  postType,
  reviewContentValid,
  reviewTopics,
  discussionCategories,
}: {
  t: Translator
  isSubmitting: boolean
  isUploading: boolean
  title: string
  titleLimitMessage: string
  /** Set when the text is too long. */
  markdownLimitMessage?: string
  markdown: string
  postType: PostType
  reviewContentValid: boolean
  reviewTopics: ReviewTopicEntry[]
  discussionCategories: DiscussionCategoryEntry[]
}): boolean {
  if (isSubmitting || isUploading) return false
  if (codePointLength(title) > POST_TITLE_MAX_LENGTH) {
    toast.error(titleLimitMessage)
    return false
  }
  if (markdownLimitMessage) {
    toast.error(markdownLimitMessage)
    return false
  }
  if (!reviewContentValid) {
    toast.error(
      t('extracted.actions.reviewMustBeAtLeastCharacters_e18d081c', {
        characters: REVIEW_MIN_CHARACTERS,
        words: REVIEW_MIN_WORDS,
        sentences: REVIEW_MIN_SENTENCES,
      }),
    )
    return false
  }

  if (!markdown.trim()) {
    toast.error(t('extracted.actions.contentIsRequired_bb0f5878'))
    return false
  }

  if (postType === 'review' && !validateReviewTopics(reviewTopics, t)) return false

  if (postType === 'discussion' && discussionCategories.some(hasUnchosenTopicText)) {
    toast.error(t('shared.discussionTopicNotChosen'))
    return false
  }

  return true
}

// Submission skips an entry without a topic or hashtag, so its text would vanish without a word.
function hasUnchosenTopicText(entry: DiscussionCategoryEntry): boolean {
  return !entry.topicId && !entry.hashtag.trim() && entry.topicName.trim() !== ''
}

function validateReviewTopics(reviewTopics: ReviewTopicEntry[], t: Translator): boolean {
  if (reviewTopics.length === 0) {
    toast.error(t('extracted.actions.atLeastOneTopicIsRequired_489c8601'))
    return false
  }
  for (const topic of reviewTopics) {
    if (!topic.topicId) {
      toast.error(t('extracted.actions.aTopicIsRequiredForEach_5384f02e'))
      return false
    }
    if (topic.rating === 0) {
      toast.error(t('extracted.actions.aStarRatingIsRequiredFor_9d3f83a6'))
      return false
    }
  }
  if (
    reviewTopics.length >= 2 &&
    reviewTopics.every(topic => topic.rating === reviewTopics[0]!.rating)
  ) {
    toast.error(t('extracted.actions.ratingsMustNotAllBeThe_7246fa2f'))
    return false
  }
  const topicIds = reviewTopics.map(topic => topic.topicId)
  if (new Set(topicIds).size !== topicIds.length) {
    toast.error(t('extracted.actions.duplicateTopicsAreNotAllowed_1736bc1c'))
    return false
  }
  return true
}
