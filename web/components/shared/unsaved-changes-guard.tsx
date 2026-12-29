'use client'

import { useImperativeHandle, useRef, type RefObject } from 'react'
import type { Dismissal } from '@/hooks/use-guarded-dismissal'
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
export function UnsavedChangesGuard({
  dirty,
  dismissal,
}: {
  dirty: boolean
  dismissal?: RefObject<Dismissal | null>
}) {
  return dirty ? <Question dismissal={dismissal} /> : null
}

function Question({ dismissal }: { dismissal?: RefObject<Dismissal | null> }) {
  const t = useTranslations()
  const guard = useUnsavedChanges(true)
  const restore = useRef<HTMLElement | null>(null)
  useImperativeHandle(dismissal, () => ({
    ask(leave, field) {
      restore.current = field
      guard.ask(leave)
    },
  }))
  return (
    <AlertDialog
      open={guard.open}
      onOpenChange={open => {
        if (!open) guard.cancel()
      }}
    >
      <AlertDialogContent
        // Focus can reach Keep editing before Radix moves its document
        // listener from the form to this alert. Escape still belongs here.
        onKeyDown={event => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          guard.cancel()
        }}
        onCloseAutoFocus={event => {
          const field = restore.current
          restore.current = null
          if (!field?.isConnected) return
          event.preventDefault()
          field.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t('shared.landingPageEditor.leaveTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('shared.landingPageEditor.leaveDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('shared.landingPageEditor.stay')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              restore.current = null
              guard.handleLeave()
            }}
          >
            {t('shared.landingPageEditor.leave')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
