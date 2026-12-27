'use client'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toReviewDisputeSummary, type ReviewDispute } from '@/types/review-disputes'
import { useTranslations } from '@/lib/i18n/use-translations'
import { DisputeContext } from './dispute-context'
import { DisputeDetail, type DisputeDetailActions } from './dispute-detail'

interface DisputeDetailDialogProps extends DisputeDetailActions {
  dispute: ReviewDispute | null
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

/** Staff review one dispute here: the full claim, the AI draft and every action. */
export function DisputeDetailDialog({
  dispute,
  onClose,
  onCloseAutoFocus,
  ...actions
}: DisputeDetailDialogProps) {
  const t = useTranslations()
  return (
    <Dialog
      open={dispute !== null}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        data-pw='dispute-detail-dialog'
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>{t('extracted.disputes.disputesTable.review_aff0766a')}</DialogTitle>
          <DialogDescription>
            {t(
              'extracted.disputes.disputeDetailDialog.reviewThisDisputeAndDecideHowToRespond_63c1e56c',
            )}
          </DialogDescription>
        </DialogHeader>
        {dispute ? (
          <>
            <DisputeContext dispute={toReviewDisputeSummary(dispute)} />
            <DisputeDetail
              dispute={dispute}
              {...actions}
            />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
