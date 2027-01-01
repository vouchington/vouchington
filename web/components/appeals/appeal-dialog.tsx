'use client'

import { useGuardedDismissal } from '@vouchington/react-unsaved-changes'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { AppealForm } from './appeal-form'
import { useTranslations } from '@/lib/i18n/use-translations'

type AppealDialogProps =
  | {
      warningId: string
      communityBanId?: never
      postId?: never
      postRemovalKind?: never
      suspension?: never
    }
  | {
      warningId?: never
      communityBanId: string
      postId?: never
      postRemovalKind?: never
      suspension?: never
    }
  | {
      warningId?: never
      communityBanId?: never
      postId: string
      postRemovalKind?: 'platform' | 'community'
      suspension?: never
    }
  | {
      warningId?: never
      communityBanId?: never
      postId?: never
      postRemovalKind?: never
      suspension: true
    }

export function AppealDialog({
  warningId,
  communityBanId,
  postId,
  postRemovalKind,
  suspension,
  onBanUnavailable,
}: AppealDialogProps & { onBanUnavailable?: (statement: string) => void }) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const dismiss = useGuardedDismissal(setOpen)

  let targetType: 'warning' | 'ban' | 'removal' | 'suspension'
  let targetId: string | undefined
  if (warningId) {
    targetType = 'warning'
    targetId = warningId
  } else if (communityBanId) {
    targetType = 'ban'
    targetId = communityBanId
  } else if (postId) {
    targetType = 'removal'
    targetId = postId
  } else if (suspension) {
    targetType = 'suspension'
    targetId = undefined
  } else {
    throw new Error('AppealDialog requires warningId, communityBanId, postId, or suspension')
  }

  return (
    <Dialog
      open={open}
      onOpenChange={submitting ? undefined : dismiss.handleOpenChange}
    >
      <DialogTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='touchSm'
          data-pw='appeal-dialog-trigger'
        >
          {t('extracted.appeals.appealDialog.fileAnAppeal_0251bf47')}
        </Button>
      </DialogTrigger>
      <DialogContent
        hideCloseButton={submitting}
        onFocusCapture={dismiss.handleFocusCapture}
        className='sm:max-w-lg'
        onInteractOutside={dismiss.handleSelectDialogOutside}
      >
        <DialogHeader>
          <DialogTitle>{t('extracted.appeals.appealDialog.fileAnAppeal_0251bf47')}</DialogTitle>
          <DialogDescription>
            {t('extracted.appeals.appealDialog.explainWhyYouBelieveThisModeration_db9f6d10')}
          </DialogDescription>
        </DialogHeader>
        <AppealForm
          dismissal={dismiss.guard}
          onSubmittingChange={setSubmitting}
          targetType={targetType}
          targetId={targetId}
          postRemovalKind={postRemovalKind}
          onSuccess={() => setOpen(false)}
          onBanUnavailable={onBanUnavailable}
        />
      </DialogContent>
    </Dialog>
  )
}
