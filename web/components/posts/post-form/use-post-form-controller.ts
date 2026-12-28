import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ExperienceFieldErrors } from '../experience-validation'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import { useDiscussionCategoryState } from './discussion-category-state'
import { usePostImageState } from './image-state'
import { getInitialExperienceTemplateKey, getInitialStructuredData } from './initial-state'
import { useMarkdownPreview } from './markdown-preview'
import { useReviewTopicState } from './review-topic-state'
import { useTextareaAutoResize } from './textarea-auto-resize'
import { useAudienceField } from './use-audience-field'
import type { PostFormProps } from './types'
import { usePostFormProtectedSubmit } from './use-post-form-protected-submit'
import { useExperienceProfileState } from './use-experience-profile-state'
import { usePostFormCommunity } from './use-post-form-community'

const emptyRelatedUrls: NonNullable<PostFormProps['initialRelatedUrls']> = []

export function usePostFormController(props: PostFormProps) {
  const {
    postType,
    post,
    initialRelatedUrls = emptyRelatedUrls,
    userFinancialProfile,
    initialFinancialProfileLoadFailed = false,
    currentUserId,
    currentUserName,
    canManageExperienceProfile,
    experienceProfileSubject,
    // A fixed subject carries its own access state, so its pages do not load the options.
    experienceSubjectOptions = experienceProfileSubject ? [experienceProfileSubject] : undefined,
    isAdmin = false,
    initialReviewTopic,
    initialReviewExperiences,
    experienceFollowUp,
    initialDiscussionCategories,
    communityId,
    communitySlug,
    communityVisibility,
    communityPendingRedirectPath,
    initialCommunitySlug,
    communityOptions,
    onSubmitted,
  } = props
  const { back, push } = useRouter()
  const isEdit = post !== undefined
  const canManageProfile = canManageExperienceProfile ?? !isEdit
  const canSaveExperienceProfile =
    canManageProfile && (!isEdit || Boolean(experienceProfileSubject))
  const contentLocked = isEdit && post.can_edit_content === false
  const community = usePostFormCommunity({
    post,
    communityId,
    communitySlug,
    communityVisibility,
    communityPendingRedirectPath,
    initialCommunitySlug,
    communityOptions,
  })
  const [title, setTitle] = useState(post?.title ?? '')
  const [markdown, setMarkdown] = useState(post?.markdown ?? '')
  const [experienceTemplateKey, setExperienceTemplateKey] = useState(() =>
    getInitialExperienceTemplateKey(props),
  )
  const [structuredData, setStructuredData] = useState(() => getInitialStructuredData(props))
  const [experienceFieldErrors, setExperienceFieldErrors] = useState<ExperienceFieldErrors>({})
  const [isAnonymous, setIsAnonymous, anonymityEdited] = useAudienceField(
    experienceFollowUp?.isAnonymous ?? post?.is_anonymous ?? false,
  )
  const [reviewExperienceSelections, setReviewExperienceSelections] = useState<
    Partial<Record<'anonymous' | 'named', ReviewLinkedExperience[]>>
  >({})
  const reviewExperienceAudience = isAnonymous ? 'anonymous' : 'named'
  const reviewExperiences = reviewExperienceSelections[reviewExperienceAudience]
  const initialSelection = initialReviewExperiences?.[reviewExperienceAudience]
  const selectedReviewExperiences = reviewExperiences ?? initialSelection ?? []
  const [language, setLanguage] = useState<string | null>(post?.declared_language ?? null)
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false)
  const [saveToProfile, setSaveToProfile] = useState(false)
  const [proofFile, setProofFile] = useState<File | null>(null)
  const experienceProfile = useExperienceProfileState({
    structuredData,
    initialProfile: userFinancialProfile,
    initialLoadFailed: initialFinancialProfileLoadFailed,
    currentUserId,
    initialSubjectId: experienceProfileSubject?.is_self
      ? undefined
      : experienceProfileSubject?.individual_id,
    isEdit,
    experienceTemplateKey,
    setStructuredData,
    setSaveToProfile,
    onSubjectChange: () => setProofFile(null),
    subjectOptions: experienceSubjectOptions,
  })
  const slugRef = useRef(post?.slug ?? '')
  const initialSlugRef = useRef(post?.slug ?? '')
  const hpWebsiteRef = useRef<HTMLInputElement>(null)
  const hpPhoneRef = useRef<HTMLInputElement>(null)
  const textareaRef = useTextareaAutoResize(markdown)
  const preview = useMarkdownPreview(markdown)
  const reviews = useReviewTopicState({ post, initialReviewTopic })
  const discussions = useDiscussionCategoryState(initialDiscussionCategories)
  const imageState = usePostImageState(post)
  const protectedSubmit = usePostFormProtectedSubmit({
    addApprovedCard: experienceProfile.approvedCardOptIn?.checked,
    broadcast: community.broadcast,
    audienceEdited: community.audienceEdited,
    anonymityEdited,
    contentLocked,
    experienceTemplateKey,
    followUpToPostId: experienceFollowUp?.id,
    discussions,
    effectiveCommunityId: community.effectiveCommunityId,
    effectiveCommunitySlug: community.effectiveCommunitySlug,
    effectivePendingRedirectPath: community.effectivePendingRedirectPath,
    hpPhoneRef,
    hpWebsiteRef,
    imageState,
    initialRelatedUrls,
    initialSlugRef,
    isAdmin,
    isAnonymous,
    isEdit,
    language,
    markdown,
    onSubmitted,
    post,
    postType,
    privacy: community.privacy,
    proofFile,
    push,
    reviews,
    reviewExperienceIds: reviewExperiences?.map(experience => experience.id),
    saveToProfile,
    setExperienceFieldErrors,
    slugRef,
    structuredData,
    title,
    userFinancialProfile: experienceProfile.profile,
    subjectIndividualId: experienceProfile.subjectIndividualId,
    profileBlocksSubmit: experienceProfile.loading,
  })
  const handleSlugChange = (value: string) => {
    slugRef.current = value
  }
  return {
    ...protectedSubmit,
    ...community,
    contentLocked,
    clearExperienceFieldErrors: () => setExperienceFieldErrors({}),
    experienceFieldErrors,
    experienceTemplateKey,
    discussions,
    handleBack: back,
    handleSlugChange,
    hpPhoneRef,
    hpWebsiteRef,
    imageState,
    initialRelatedUrls,
    isAdvancedOpen,
    isAnonymous,
    anonymityLocked:
      experienceFollowUp !== undefined || post?.experience_series_anonymity_locked === true,
    isEdit,
    language,
    markdown,
    post,
    postType,
    preview,
    proofFile,
    reviews,
    selectedReviewExperiences,
    handleReviewExperiencesChange: (experiences: ReviewLinkedExperience[]) =>
      setReviewExperienceSelections(selections => ({
        ...selections,
        [reviewExperienceAudience]: experiences,
      })),
    saveToProfile,
    setExperienceTemplateKey,
    setIsAdvancedOpen,
    setIsAnonymous,
    setLanguage,
    setMarkdown,
    setProofFile,
    setSaveToProfile,
    setStructuredData,
    setTitle,
    structuredData,
    textareaRef,
    title,
    experienceProfile,
    currentUserId,
    currentUserName,
    experienceSubjectOptions,
    experienceProfileSubject,
    canManageExperienceProfile: canManageProfile,
    canSaveExperienceProfile: canSaveExperienceProfile && !experienceProfile.awaitingAccess,
  }
}
