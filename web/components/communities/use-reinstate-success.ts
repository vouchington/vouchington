'use client'

import { useRouter } from 'next/navigation'
import { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

/** Says where an applied reinstatement left the post: published, or back in the approval queue. */
export function useReinstateSuccess(communitySlug: string) {
  const t = useTranslations()
  const router = useRouter()
  return ({ returned_to_queue }: { returned_to_queue: boolean }) => {
    if (!returned_to_queue) {
      onSuccess(t('extracted.communities.communityAutomodReviewPanel.postReinstated_7ba8307f'))
      return
    }
    onSuccess(t('moderation.modlog.returnedToQueue'), {
      description: t('moderation.reinstate.approveToPublish'),
      action: {
        label: t('moderation.reinstate.openQueue'),
        onClick: () => router.push(`/communities/${communitySlug}/settings/moderation?tab=posts`),
      },
    })
  }
}
