import {
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  type SubmitEvent,
} from 'react'
import type { ExperienceTemplateKey, StructuredDataState } from '../experience-fields-state'
import type { ExperienceFieldErrors } from '../experience-validation'
import { useTranslations } from '@/lib/i18n/use-translations'
import { usePostMarkdownLimit } from '@/hooks/use-post-markdown-limit'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { useRecaptchaToken } from '@/hooks/use-recaptcha-token'
import { getReviewMetrics } from './review-metrics'
import { validatePostForm } from './review-validation'
import { useDiscussionCategoryState } from './discussion-category-state'
import { usePostImageState } from './image-state'
import { useReviewTopicState } from './review-topic-state'
import { usePostFormSubmit } from './submit-handler'
import type { PostFormProps } from './types'
import type { Post, PostBroadcast, PostPrivacy } from '@/types/posts'

export function usePostFormProtectedSubmit({
  addApprovedCard,
  audienceEdited,
  anonymityEdited,
  broadcast,
  contentLocked,
  experienceTemplateKey,
  followUpToPostId,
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
  reviewExperienceIds,
  saveToProfile,
  setExperienceFieldErrors,
  slugRef,
  structuredData,
  title,
  userFinancialProfile,
  subjectIndividualId,
  profileBlocksSubmit,
}: {
  addApprovedCard?: boolean
  audienceEdited: boolean
  anonymityEdited: boolean
  broadcast: PostBroadcast
  contentLocked: boolean
  experienceTemplateKey: ExperienceTemplateKey | null
  followUpToPostId?: string
  discussions: ReturnType<typeof useDiscussionCategoryState>
  effectiveCommunityId?: string
  effectiveCommunitySlug?: string
  effectivePendingRedirectPath?: string
  hpPhoneRef: RefObject<HTMLInputElement | null>
  hpWebsiteRef: RefObject<HTMLInputElement | null>
  imageState: ReturnType<typeof usePostImageState>
  initialRelatedUrls: NonNullable<PostFormProps['initialRelatedUrls']>
  initialSlugRef: RefObject<string>
  isAdmin: boolean
  isAnonymous: boolean
  isEdit: boolean
  language: string | null
  markdown: string
  onSubmitted?: PostFormProps['onSubmitted']
  post?: Post
  postType: PostFormProps['postType']
  privacy: PostPrivacy
  proofFile: File | null
  push: (href: string) => void
  reviews: ReturnType<typeof useReviewTopicState>
  reviewExperienceIds?: string[]
  saveToProfile: boolean
  setExperienceFieldErrors: Dispatch<SetStateAction<ExperienceFieldErrors>>
  slugRef: RefObject<string>
  structuredData: StructuredDataState
  title: string
  userFinancialProfile: PostFormProps['userFinancialProfile']
  subjectIndividualId?: string
  profileBlocksSubmit: boolean
}) {
  // A server refresh may replace props while the mounted editor keeps its draft.
  const initialContent = useRef({ title: post?.title ?? '', markdown: post?.markdown ?? '' })
  const t = useTranslations()
  const turnstile = useTurnstileToken(
    effectiveCommunitySlug ? 'communities.create-post' : 'posts.create',
  )
  const recaptcha = useRecaptchaToken()
  const recaptchaTokenRef = useRef<string | undefined>(undefined)
  const [preparing, setPreparing] = useState(false)
  const isSubmittingRef = useRef(false)
  const submit = usePostFormSubmit({
    communityPendingRedirectPath: effectivePendingRedirectPath,
    communitySlug: effectiveCommunitySlug,
    isEdit,
    router: { push },
    onCaptchaConsumed: turnstile.reset,
    onExperienceFieldErrors: setExperienceFieldErrors,
    onSubmitted,
    proofFile,
    submitInput: () => ({
      addApprovedCard,
      broadcast,
      audienceEdited,
      anonymityEdited,
      cfTurnstileResponse: turnstile.token ?? undefined,
      recaptchaToken: recaptchaTokenRef.current,
      communityId: effectiveCommunityId,
      communitySlug: effectiveCommunitySlug,
      contentLocked,
      experienceTemplateKey,
      followUpToPostId,
      discussionCategories: discussions.discussionCategories,
      discussionCategoriesChanged: discussions.discussionCategoriesChanged,
      hpPhone: hpPhoneRef.current?.value ?? '',
      hpWebsite: hpWebsiteRef.current?.value ?? '',
      ...imageState.getSubmissionImages(),
      initialRelatedUrls,
      isAnonymous,
      isEdit,
      language,
      markdown,
      post: post && { ...post, ...initialContent.current },
      postType,
      privacy,
      reviewTopics: reviews.reviewTopics,
      reviewExperienceIds,
      saveToProfile,
      ...(slugRef.current !== initialSlugRef.current && { slug: slugRef.current }),
      structuredData,
      title,
      userFinancialProfile,
      subjectIndividualId,
    }),
  })
  const reviewMetrics = getReviewMetrics({ contentLocked, isAdmin, markdown, postType })
  const markdownLimit = usePostMarkdownLimit(contentLocked ? '' : markdown, post?.markdown)
  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (profileBlocksSubmit) return
    if (
      postType === 'experience' &&
      !contentLocked &&
      (!Array.isArray(structuredData.topic_ids) || structuredData.topic_ids.length === 0)
    ) {
      setExperienceFieldErrors({ topic_ids: 'required' })
      document.getElementById('experience-primary-topic')?.focus()
      return
    }
    setExperienceFieldErrors({})
    const valid = validatePostForm({
      t,
      titleLimitMessage: t('shared.postTitleLimit'),
      markdownLimitMessage: markdownLimit.isTooLong
        ? t('shared.characterLimit', { max: markdownLimit.max! })
        : undefined,
      title: contentLocked ? '' : title,
      isSubmitting: submit.isSubmitting,
      isUploading: imageState.isUploading,
      markdown,
      postType,
      reviewContentValid: reviewMetrics.valid,
      reviewTopics: reviews.reviewTopics,
      discussionCategories: discussions.discussionCategories,
    })
    if (!valid || isSubmittingRef.current) return
    isSubmittingRef.current = true
    setPreparing(true)
    try {
      if (!isEdit) {
        recaptchaTokenRef.current = (await recaptcha.execute('create_post')) ?? undefined
      }
      await submit.handleSubmitPost()
    } finally {
      setPreparing(false)
      isSubmittingRef.current = false
    }
  }
  const state = { ...submit, isSubmitting: preparing || submit.isSubmitting }
  return { handleSubmit, markdownLimit, reviewMetrics, submit: state, turnstile }
}
