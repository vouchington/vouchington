'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ApiError } from '@vouchington/api-client'
import onError from '@/lib/on-error'
import { getContributionLimitDisplayMessages } from '@/lib/api/contribution-limit-message'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { createLinkPost } from '@/lib/api/client/post-mutations'
import { getPostSlugFromType } from '@/lib/route-configs'
import { getPostPath } from '@/lib/post-helpers'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'

export type StartDiscussionActionProps = { urlId: string }

export type StartDiscussionAction = ReturnType<typeof useStartDiscussionAction>

export function useStartDiscussionAction(props: StartDiscussionActionProps | null) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const router = useRouter()
  const [isCreating, setIsCreating] = useState(false)
  const [usernameDialogOpen, setUsernameDialogOpen] = useState(false)
  const emailRecovery = useEmailVerificationRecovery()

  async function handleStartDiscussion() {
    if (!props) return
    setIsCreating(true)
    try {
      const result = await createLinkPost({ url_id: props.urlId })
      const post = result.post
      router.push(getPostPath(getPostSlugFromType(post.post_type), post))
    } catch (err) {
      if (isEmailVerificationRequired(err)) {
        emailRecovery?.openEmailVerificationRecovery()
        setIsCreating(false)
        return
      }
      if (err instanceof ApiError && err.code === 'IDENTITY_REQUIRED') {
        setUsernameDialogOpen(true)
        setIsCreating(false)
        return
      }
      onError(err, {
        fallback: t('extracted.actions.failedToCreateLinkPost_ae3bf6b0'),
        displayMessageByCode: getContributionLimitDisplayMessages(t, uiLocale, err, 'post'),
        tags: { action: 'start-discussion' },
      })
      setIsCreating(false)
    }
  }

  function handleUsernameSet() {
    setUsernameDialogOpen(false)
    void handleStartDiscussion()
  }

  function handleUsernameClose() {
    setUsernameDialogOpen(false)
    setIsCreating(false)
  }

  return {
    handleStartDiscussion,
    isCreating,
    usernameDialogOpen,
    handleUsernameSet,
    handleUsernameClose,
  }
}
