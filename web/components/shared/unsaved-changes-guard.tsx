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
} from '@/components/ui/alert-dialog'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'
import { useTranslations } from '@/lib/i18n/use-translations'

/** Asks before a link or shortcut leaves the page while `dirty`; closing the tab asks natively. */
export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  const t = useTranslations()
  const guard = useUnsavedChanges(dirty)
  return (
    <AlertDialog
      open={guard.open}
      onOpenChange={open => {
        if (!open) guard.cancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('shared.landingPageEditor.leaveTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('shared.landingPageEditor.leaveDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('shared.landingPageEditor.stay')}</AlertDialogCancel>
          <AlertDialogAction onClick={guard.handleLeave}>
            {t('shared.landingPageEditor.leave')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
