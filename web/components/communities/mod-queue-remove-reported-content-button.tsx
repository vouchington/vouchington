'use client'

import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ModQueueRemoveReportedContentButton({
  disabled,
  onConfirm,
}: {
  disabled: boolean
  onConfirm: () => void
}) {
  const t = useTranslations()
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          data-pw='mod-queue-reports-remove'
          size='sm'
          variant='outline'
          disabled={disabled}
        >
          <Trash2 className='size-4' />
          {t('extracted.communities.modQueueReports.remove_c3812fc4')}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('extracted.communities.modQueueReports.removeContentTitle_d4915e6b')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('extracted.communities.modQueueReports.removeContentDescription_e83a27c0')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            {t('extracted.communities.modQueueReports.cancel_19766ed6')}
          </AlertDialogCancel>
          <AlertDialogAction
            data-pw='mod-queue-reports-remove-confirm'
            onClick={onConfirm}
          >
            {t('extracted.communities.modQueueReports.remove_c3812fc4')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
