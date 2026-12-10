import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ExperienceTemplateKey } from '../experience-fields-state'
import type { ExperienceFieldErrors } from '../experience-validation'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import { useDiscussionCategoryState } from './discussion-category-state'
import { usePostImageState } from './image-state'
import { getAudienceDefaults, getInitialStructuredData } from './initial-state'
import { useMarkdownPreview } from './markdown-preview'
import { useReviewTopicState } from './review-topic-state'
import { useTextareaAutoResize } from './textarea-auto-resize'
import { communityPendingPostsHref } from '@/lib/links/entity-href'
import type { PostFormProps } from './types'
import { usePostFormProtectedSubmit } from './use-post-form-protected-submit'
import { useExperienceProfileState } from './use-experience-profile-state'

const emptyRelatedUrls: NonNullable<PostFormProps['initialRelatedUrls']> = []
const emptyCommunityOptions: NonNullable<PostFormProps['communityOptions']> = []

export function usePostFormController({
  postType,
  post,
  initialRelatedUrls = emptyRelatedUrls,
  userFinancialProfile,
  initialFinancialProfileLoadFailed = false,
  currentUserId,
  currentUserName,
  experienceSubjectOptions,
  canManageExperienceProfile,
  experienceProfileSubject,
  isAdmin = false,
  initialReviewTopic,
  initialReviewExperiences,
  initialExperienceTopic,
  experienceFollowUp,
  initialDiscussionCategories,
  communityId,
  communitySlug,
  communityVisibility,
  communityPendingRedirectPath,
  initialCommunitySlug,
  communityOptions = emptyCommunityOptions,
  onSubmitted,
}: PostFormProps) {
  const { back, push } = useRouter()
  const isEdit = post !== undefined
  const canManageProfile = canManageExperienceProfile ?? !isEdit
  const canSaveExperienceProfile =
    canManageProfile && (!isEdit || Boolean(experienceProfileSubject))
  const contentLocked = isEdit && post.can_edit_content === false
  const [selectedCommunitySlug, setSelectedCommunitySlug] = useState(
    communitySlug ?? initialCommunitySlug ?? '',
  )
  const selectedCommunity = communityOptions.find(
    community => community.slug === selectedCommunitySlug,
  )
  const effectiveCommunitySlug = communitySlug ?? selectedCommunity?.slug
  const effectiveCommunityId = communityId ?? selectedCommunity?.id
  const effectiveCommunityVisibility = communityVisibility ?? selectedCommunity?.visibility
  const effectivePendingRedirectPath =
    communityPendingRedirectPath ??
    (selectedCommunity?.post_approval_required_at
      ? communityPendingPostsHref(selectedCommunity)
      : undefined)
  const audience = getAudienceDefaults({
    post,
    communitySlug: effectiveCommunitySlug,
    communityVisibility: effectiveCommunityVisibility,
  })
  const [title, setTitle] = useState(post?.title ?? '')
  const [markdown, setMarkdown] = useState(post?.markdown ?? '')
  const [experienceTemplateKey, setExperienceTemplateKey] = useState<ExperienceTemplateKey | null>(
    post
      ? ((post.experience_template_key as ExperienceTemplateKey | null) ?? null)
      : (initialExperienceTopic?.vertical ?? null),
  )
  const [structuredData, setStructuredData] = useState(() =>
    getInitialStructuredData({ post, initialExperienceTopic, userFinancialProfile }),
  )
  const [experienceFieldErrors, setExperienceFieldErrors] = useState<ExperienceFieldErrors>({})
  const [broadcast, setBroadcast] = useState(audience.initialBroadcast)
  const [privacy, setPrivacy] = useState(audience.initialPrivacy)
  const [isAnonymous, setIsAnonymous] = useState(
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
    initialProfile: userFinancialProfile,
    initialLoadFailed: initialFinancialProfileLoadFailed,
    currentUserId,
    initialSubjectId: experienceProfileSubject?.individual_id,
    isEdit,
    experienceTemplateKey,
    setStructuredData,
    setSaveToProfile,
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
    broadcast,
    contentLocked,
    experienceTemplateKey,
    followUpToPostId: experienceFollowUp?.id,
    discussions,
    effectiveCommunityId,
    effectiveCommunitySlug,
    effectivePendingRedirectPath,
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
    privacy,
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
  const handleSelectedCommunityChange = (nextSlug: string) => {
    setSelectedCommunitySlug(nextSlug)
    const nextCommunity = communityOptions.find(community => community.slug === nextSlug)
    const nextAudience = getAudienceDefaults({
      communitySlug: nextCommunity?.slug,
      communityVisibility: nextCommunity?.visibility,
    })
    setBroadcast(nextAudience.initialBroadcast)
    setPrivacy(nextAudience.initialPrivacy)
  }
  return {
    ...protectedSubmit,
    audience,
    broadcast,
    communityOptions,
    communitySlug,
    contentLocked,
    clearExperienceFieldErrors: () => setExperienceFieldErrors({}),
    experienceFieldErrors,
    experienceTemplateKey,
    discussions,
    handleBack: back,
    handleSelectedCommunityChange,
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
    privacy,
    proofFile,
    reviews,
    selectedReviewExperiences,
    handleReviewExperiencesChange: (experiences: ReviewLinkedExperience[]) =>
      setReviewExperienceSelections(selections => ({
        ...selections,
        [reviewExperienceAudience]: experiences,
      })),
    saveToProfile,
    selectedCommunitySlug,
    setBroadcast,
    setExperienceTemplateKey,
    setIsAdvancedOpen,
    setIsAnonymous,
    setLanguage,
    setMarkdown,
    setPrivacy,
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
    canSaveExperienceProfile,
  }
}
