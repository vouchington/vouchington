'use client'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useTranslations } from '@/lib/i18n/use-translations'

export function DialogLoadError({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const t = useTranslations()
  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('shared.dialogLoadError.title')}</DialogTitle>
          <DialogDescription>{t('shared.dialogLoadError.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type='button'
            onClick={() => window.location.reload()}
          >
            {t('shared.dialogLoadError.reload')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
