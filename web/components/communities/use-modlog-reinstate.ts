'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { recordCommunityAutomodFeedback } from '@/lib/api/client/community-automod'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

/** Reinstates a removed post from moderation history through the Automod review feedback action. */
export function useModlogReinstate(communitySlug: string, refresh: () => Promise<void>) {
  const t = useTranslations()
  const [reinstating, setReinstating] = useState(false)

  async function reinstate(sourceKey: string) {
    if (reinstating) return
    setReinstating(true)
    try {
      const result = await recordCommunityAutomodFeedback(communitySlug, sourceKey, {
        outcome: 'false_positive',
        action: 'reinstate',
        reason_code: null,
        note: null,
      })
      if (result.applied_action) {
        onSuccess(t('extracted.communities.communityAutomodReviewPanel.postReinstated_7ba8307f'))
      } else {
        toast.warning(
          t('extracted.communities.communityAutomodReviewPanel.postNotReinstated_c4a8f631'),
        )
      }
      await refresh()
    } catch (err) {
      onError(err, {
        fallback: t(
          'extracted.communities.communityAutomodReviewPanel.failedToSaveAutomodReview_c1bee2b5',
        ),
      })
    } finally {
      setReinstating(false)
    }
  }

  return { reinstating, reinstate }
}
