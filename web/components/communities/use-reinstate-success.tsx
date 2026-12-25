'use client'

import { toast } from 'sonner'
import { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { OpenQueueLink } from './open-queue-link'

let queueToasts = 0

/** Reports an applied reinstatement, and says when the post went back to the approval queue. */
export function useReinstateSuccess(communitySlug: string) {
  const t = useTranslations()
  return ({ returned_to_queue }: { returned_to_queue: boolean }) => {
    if (!returned_to_queue) {
      onSuccess(t('extracted.communities.communityAutomodReviewPanel.postReinstated_7ba8307f'))
      return
    }
    queueToasts += 1
    const id = `returned-to-queue-${queueToasts}`
    onSuccess(t('moderation.modlog.returnedToQueue'), {
      id,
      description: t('moderation.reinstate.approveToPublish'),
      action: (
        <OpenQueueLink
          communitySlug={communitySlug}
          label={t('moderation.reinstate.openQueue')}
          onOpen={() => toast.dismiss(id)}
        />
      ),
    })
  }
}
