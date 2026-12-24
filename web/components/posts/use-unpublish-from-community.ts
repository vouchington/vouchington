'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { unpublishCommunityPost } from '@/lib/api/client/community-post-decisions'
import onError from '@/lib/on-error'

export function useUnpublishFromCommunity({
  communityId,
  postId,
}: {
  communityId: string
  postId: string
}) {
  const t = useTranslations()
  const { refresh } = useRouter()
  const [isUnpublishing, setIsUnpublishing] = useState(false)

  const handleUnpublish = async (): Promise<boolean> => {
    if (isUnpublishing) return false
    setIsUnpublishing(true)
    try {
      await unpublishCommunityPost(communityId, postId)
      refresh()
      return true
    } catch (err) {
      onError(err, { fallback: t('extracted.actions.failedToUnpublishPostPleaseTry_d6083f8e') })
      return false
    } finally {
      setIsUnpublishing(false)
    }
  }

  return { isUnpublishing, handleUnpublish }
}
