'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { hasErrorCode, ApiError } from '@vouchington/api-client'
import onError from '@/lib/on-error'
import { getContributionLimitDisplayMessages } from '@/lib/api/contribution-limit-message'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { createStoryPostFromStory } from '@/lib/api/client/stories'
import { createLinkPost } from '@/lib/api/client/post-mutations'
import { getPostSlugFromType } from '@/lib/route-configs'
import { getPostPath } from '@/lib/post-helpers'
import type { Post } from '@/types/posts'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'

export interface StartStoryDiscussionProps {
  storyId: string
  fallbackUrlId: string
  onCreated?: (href: string) => void
}

export function useStartStoryDiscussionAction(props: StartStoryDiscussionProps | null) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const router = useRouter()
  const [isCreating, setIsCreating] = useState(false)
  const emailRecovery = useEmailVerificationRecovery()

  async function handleStartStoryDiscussion() {
    if (!props) return
    setIsCreating(true)
    try {
      const result = await createStoryPostFromStory(props.storyId)
      publishCreatedPost(result.post)
    } catch (err) {
      if (hasErrorCode(err, 'FEED_NOT_DISCOVERABLE')) {
        try {
          const linkResult = await createLinkPost({ url_id: props.fallbackUrlId })
          publishCreatedPost(linkResult.post)
          return
        } catch (err_) {
          if (isEmailVerificationRequired(err_)) {
            emailRecovery?.openEmailVerificationRecovery()
          } else {
            onError(err_, {
              fallback: t('extracted.actions.failedToCreateDiscussion_32b8240f'),
              displayMessageByCode: getContributionLimitDisplayMessages(t, uiLocale, err_, 'post'),
              tags: { action: 'start-story-discussion' },
            })
          }
        }
      } else if (err instanceof ApiError && err.status === 409) {
        router.refresh()
      } else {
        onError(err, {
          fallback: t('extracted.actions.failedToCreateStoryDiscussion_a913b916'),
          displayMessageByCode: getContributionLimitDisplayMessages(t, uiLocale, err, 'post'),
          tags: { action: 'start-story-discussion' },
        })
      }
      setIsCreating(false)
    }
  }

  function publishCreatedPost(post: Post) {
    const href = getPostPath(getPostSlugFromType(post.post_type), post)
    props?.onCreated?.(href)
    router.push(href)
  }

  return { handleStartStoryDiscussion, isCreating }
}
