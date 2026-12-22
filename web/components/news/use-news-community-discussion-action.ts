'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useRecaptchaToken } from '@/hooks/use-recaptcha-token'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { communityPendingPostsHref } from '@/lib/links/entity-href'
import { ApiError } from '@vouchington/api-client'
import onError from '@/lib/on-error'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import {
  readContributionQuotaError,
  type ContributionQuotaError,
} from '@/lib/api/contribution-limit-message'
import {
  createLinkedCommunityDiscussion,
  loadAvailableCommunities,
} from './news-community-discussion-helpers'
import type {
  NewsCommunityDiscussionTarget,
  NewsCommunityDiscussionUrl,
} from './community-discussion-types'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'

export interface UseNewsCommunityDiscussionActionProps {
  fixedCommunity?: NewsCommunityDiscussionTarget
  itemTitle?: string | null
  onClose?: () => void
  onCreated?: (href: string) => void
  relatedUrls: NewsCommunityDiscussionUrl[]
}

export function useNewsCommunityDiscussionAction({
  fixedCommunity,
  itemTitle,
  onCreated,
  onClose,
  relatedUrls,
}: UseNewsCommunityDiscussionActionProps) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { push } = useRouter()
  const [open, setOpen] = useState(Boolean(onClose))
  const [communities, setCommunities] = useState<NewsCommunityDiscussionTarget[]>(
    fixedCommunity ? [fixedCommunity] : [],
  )
  const [hasLoadedCommunities, setHasLoadedCommunities] = useState(Boolean(fixedCommunity))
  const [communitySlug, setCommunitySlug] = useState(fixedCommunity?.slug ?? '')
  const [isLoadingCommunities, setIsLoadingCommunities] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [quotaError, setQuotaError] = useState<ContributionQuotaError | null>(null)
  const [usernameDialogOpen, setUsernameDialogOpen] = useState(false)
  const turnstile = useTurnstileToken('communities.create-post')
  const recaptcha = useRecaptchaToken()
  const emailRecovery = useEmailVerificationRecovery()

  async function loadCommunities() {
    if (fixedCommunity || hasLoadedCommunities || isLoadingCommunities) return
    setIsLoadingCommunities(true)
    let hasAvailableCommunities = communities.length > 0
    const showAvailableCommunities = (available: NewsCommunityDiscussionTarget[]) => {
      hasAvailableCommunities = available.length > 0
      setCommunities(available)
      setCommunitySlug(current =>
        current && available.some(community => community.slug === current)
          ? current
          : available[0]?.slug || '',
      )
    }

    try {
      const available = await loadAvailableCommunities(showAvailableCommunities)
      showAvailableCommunities(available)
      setHasLoadedCommunities(true)
    } catch {
      onError(null, {
        fallback: hasAvailableCommunities
          ? t('extracted.posts.discussInCommunityAction.couldNotLoadEveryCommunity_017411ef')
          : t('extracted.posts.discussInCommunityAction.couldNotLoadYourCommunities_e6130bd4'),
        skipSentry: true,
      })
    } finally {
      setIsLoadingCommunities(false)
    }
  }

  async function submit() {
    if (!communitySlug || isSubmitting) return
    const selectedCommunity = communities.find(community => community.slug === communitySlug)
    if (!selectedCommunity) return
    const isPrivateCommunity = selectedCommunity.visibility === 'private'
    setQuotaError(null)
    setIsSubmitting(true)
    try {
      const recaptchaToken = await recaptcha.execute('create_post')
      const response = await createLinkedCommunityDiscussion(selectedCommunity, relatedUrls, {
        linkFailureMessage: t('extracted.actions.discussionCreatedButSomeArticleLinks_2623634f'),
        isPrivateCommunity,
        itemTitle,
        recaptchaToken,
        turnstileToken: turnstile.token,
      })
      setOpen(false)
      const requiresCommunityReview =
        response.communityPostReview?.approved_at === null &&
        response.communityPostReview.rejected_at === null &&
        response.communityPostReview.unpublished_at === null
      const href =
        selectedCommunity.post_approval_required_at || requiresCommunityReview
          ? communityPendingPostsHref({ slug: communitySlug })
          : getCanonicalPostPath(response.post)
      onClose?.()
      onCreated?.(href)
      push(href)
    } catch (err) {
      if (isEmailVerificationRequired(err)) {
        setIsSubmitting(false)
        emailRecovery?.openEmailVerificationRecovery()
        return
      }
      if (err instanceof ApiError && err.code === 'IDENTITY_REQUIRED') {
        setOpen(false)
        setUsernameDialogOpen(true)
        setIsSubmitting(false)
        return
      }
      turnstile.reset()
      const quota = readContributionQuotaError(t, uiLocale, err, 'post')
      if (quota) {
        setQuotaError(quota)
        setIsSubmitting(false)
        return
      }
      onError(err, {
        fallback: t(
          'extracted.news.newsCommunityDiscussionAction.couldNotStartDiscussion_6132b3d7',
        ),
      })
      setIsSubmitting(false)
    }
  }

  function openDialog() {
    setQuotaError(null)
    setOpen(true)
    void loadCommunities()
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && onClose && isSubmitting) return
    setQuotaError(null)
    setOpen(nextOpen)
    if (nextOpen) void loadCommunities()
    else onClose?.()
  }

  function handleUsernameSet() {
    setUsernameDialogOpen(false)
    setOpen(true)
    void submit()
  }

  function handleUsernameClose() {
    onClose?.()
    setUsernameDialogOpen(false)
    setIsSubmitting(false)
  }

  return {
    open,
    communities,
    hasLoadedCommunities,
    communitySlug,
    setCommunitySlug,
    isLoadingCommunities,
    isSubmitting,
    quotaError,
    usernameDialogOpen,
    turnstile,
    openDialog,
    handleOpenChange,
    handleUsernameSet,
    handleUsernameClose,
    submit,
  }
}
