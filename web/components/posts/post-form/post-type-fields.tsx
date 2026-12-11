'use client'

import type { Dispatch, SetStateAction } from 'react'
import type { ExperienceTemplateKey, StructuredDataState } from '../experience-fields-state'
import { ExperienceComposer, type ApprovedCardOptIn } from '../experience-composer'
import { DiscussionFields, type DiscussionCategoryEntry } from '../discussion-fields'
import { ReviewTopicsFieldset, type ReviewTopicEntry } from '../post-form-sections'
import type { FinancialProfile } from '@/types/my'
import type { Post, PostType } from '@/types/posts'
import type { ExperienceFieldErrors } from '../experience-validation'
import type { MyExperienceSubjectsResponseBody, PostResponseBody } from '@/types/api-responses'

export function PostTypeFields({
  approvedCardOptIn,
  contentLocked,
  clearExperienceFieldErrors,
  experienceFieldErrors,
  experienceTemplateKey,
  discussions,
  postType,
  reviews,
  saveToProfile,
  savedExperience,
  setExperienceTemplateKey,
  setSaveToProfile,
  setStructuredData,
  structuredData,
  userFinancialProfile,
  currentUserId,
  currentUserName,
  experienceSubjectOptions,
  selectedExperienceSubjectId,
  experienceProfileSubject,
  canManageExperienceProfile = true,
  canSaveExperienceProfile = canManageExperienceProfile,
  experienceProfileLoading = false,
  experienceProfileError = false,
  onExperienceSubjectChange,
  onRetryExperienceProfile,
}: {
  approvedCardOptIn?: ApprovedCardOptIn
  contentLocked: boolean
  clearExperienceFieldErrors: () => void
  experienceFieldErrors: ExperienceFieldErrors
  experienceTemplateKey: ExperienceTemplateKey | null
  discussions: DiscussionFieldsState
  postType: PostType
  reviews: ReviewFieldsState
  saveToProfile: boolean
  savedExperience?: Pick<Post, 'experience_template_key' | 'structured_data'>
  setExperienceTemplateKey: (vertical: ExperienceTemplateKey | null) => void
  setSaveToProfile: (save: boolean) => void
  setStructuredData: Dispatch<SetStateAction<StructuredDataState>>
  structuredData: StructuredDataState
  userFinancialProfile?: FinancialProfile | null
  currentUserId?: string
  currentUserName?: string
  experienceSubjectOptions?: MyExperienceSubjectsResponseBody['subjects']
  selectedExperienceSubjectId?: string
  experienceProfileSubject?: PostResponseBody['experience_subject']
  canManageExperienceProfile?: boolean
  canSaveExperienceProfile?: boolean
  experienceProfileLoading?: boolean
  experienceProfileError?: boolean
  onExperienceSubjectChange?: (individualId: string) => void
  onRetryExperienceProfile?: () => void
}) {
  return (
    <>
      {postType === 'experience' && (
        <ExperienceComposer
          approvedCardOptIn={approvedCardOptIn}
          templateKey={experienceTemplateKey}
          onTemplateChange={setExperienceTemplateKey}
          data={structuredData}
          onChange={setStructuredData}
          profile={userFinancialProfile}
          savedExperience={savedExperience}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          subjectOptions={experienceSubjectOptions}
          selectedSubjectId={selectedExperienceSubjectId}
          profileSubject={experienceProfileSubject}
          canManageProfile={canManageExperienceProfile}
          canSaveProfile={canSaveExperienceProfile}
          profileLoading={experienceProfileLoading}
          profileError={experienceProfileError}
          onSubjectChange={onExperienceSubjectChange}
          onRetryProfile={onRetryExperienceProfile}
          saveToProfile={saveToProfile}
          onSaveToProfileChange={setSaveToProfile}
          disabled={contentLocked}
          errors={experienceFieldErrors}
          clearErrors={clearExperienceFieldErrors}
        />
      )}
      {postType === 'review' && (
        <ReviewTopicsFieldset
          reviewTopics={reviews.reviewTopics}
          setTopicInputRef={reviews.setTopicInputRef}
          moveReviewTopic={reviews.moveReviewTopic}
          onReviewTopicChange={reviews.handleReviewTopicChange}
          onReviewRatingChange={reviews.handleReviewRatingChange}
          removeReviewTopic={reviews.removeReviewTopic}
          addReviewTopic={reviews.addReviewTopic}
        />
      )}
      {postType === 'discussion' && (
        <DiscussionFields
          categories={discussions.discussionCategories}
          disabled={contentLocked}
          onCategoryChange={discussions.handleDiscussionCategoryChange}
          onHashtagChange={discussions.handleDiscussionHashtagChange}
          onAddCategory={() => discussions.addDiscussionCategory()}
          onRemoveCategory={index => discussions.removeDiscussionCategory(index)}
          onMoveCategory={(index, direction) =>
            discussions.moveDiscussionCategory(index, direction)
          }
          pendingFocusIndexRef={discussions.pendingCategoryFocusIndexRef}
        />
      )}
    </>
  )
}

interface DiscussionFieldsState {
  addDiscussionCategory: () => void
  discussionCategories: DiscussionCategoryEntry[]
  handleDiscussionCategoryChange: (index: number, id: string, name: string) => void
  handleDiscussionHashtagChange: (index: number, hashtag: string) => void
  moveDiscussionCategory: (index: number, direction: -1 | 1) => void
  pendingCategoryFocusIndexRef: React.RefObject<number | null>
  removeDiscussionCategory: (index: number) => void
}

interface ReviewFieldsState {
  addReviewTopic: () => void
  handleReviewRatingChange: (index: number, rating: number) => void
  handleReviewTopicChange: (index: number, id: string, name: string) => void
  moveReviewTopic: (index: number, direction: -1 | 1) => void
  removeReviewTopic: (index: number) => void
  reviewTopics: ReviewTopicEntry[]
  setTopicInputRef: (index: number, element: HTMLInputElement | null) => void
}
