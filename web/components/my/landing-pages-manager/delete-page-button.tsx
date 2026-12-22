'use client'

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
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

export function DeletePageButton({
  disabled,
  onDelete,
}: {
  disabled: boolean
  onDelete: () => void
}) {
  const t = useTranslations()
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          data-pw='page-forms-delete'
          type='button'
          variant='destructive'
          disabled={disabled}
        >
          {t('extracted.landingPagesManager.pageForms.delete_e2d0a549')}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('shared.landingPageEditor.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('shared.landingPageEditor.deleteDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('shared.landingPageEditor.deleteCancel')}</AlertDialogCancel>
          <AlertDialogAction
            data-pw='page-forms-delete-confirm'
            onClick={onDelete}
          >
            {t('extracted.landingPagesManager.pageForms.delete_e2d0a549')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
