'use client'

import { useId } from 'react'
import Link from 'next/link'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { KEYBOARD_SHORTCUTS, formatShortcut, type KeyboardShortcut } from '@/lib/keyboard-shortcuts'
import {
  setSingleKeyShortcutsEnabled,
  useSingleKeyShortcutsEnabled,
} from '@/lib/single-key-shortcuts'
import { useIsMac } from '@/hooks/use-is-mac'
import { useTranslations } from '@/lib/i18n/use-translations'

export function KeyboardShortcutsDialog({
  description,
  open,
  onOpenChange,
  shortcuts = KEYBOARD_SHORTCUTS,
  title,
  viewAllLink = true,
}: {
  description?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  shortcuts?: KeyboardShortcut[]
  title?: string
  viewAllLink?: boolean
}) {
  const t = useTranslations()
  const isMac = useIsMac()
  const switchId = useId()
  const singleKeysEnabled = useSingleKeyShortcutsEnabled()

  const categories = [...new Set(shortcuts.map(s => s.category))]

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <DialogContent className='max-h-[90dvh] overflow-y-auto sm:max-w-md'>
        <DialogHeader>
          <DialogTitle data-pw='keyboard-shortcuts-title'>
            {title ?? t('extracted.navigation.derivePageShortcuts.keyboardShortcuts_59cdaa26')}
          </DialogTitle>
          <DialogDescription>
            {description ?? t('shared.navigation.shortcutsHint')}
          </DialogDescription>
        </DialogHeader>

        <div className='flex items-start justify-between gap-4 rounded-md border p-3'>
          <div className='space-y-1'>
            <Label htmlFor={switchId}>{t('extracted.lib.keyboardShortcuts.singleKeyLabel')}</Label>
            <p
              id={`${switchId}-help`}
              className='text-xs text-muted-foreground'
            >
              {t('extracted.lib.keyboardShortcuts.singleKeyHelp')}
            </p>
          </div>
          <Switch
            id={switchId}
            aria-describedby={`${switchId}-help`}
            checked={singleKeysEnabled}
            onCheckedChange={setSingleKeyShortcutsEnabled}
            data-pw='single-key-shortcuts-switch'
          />
        </div>

        <div className='space-y-4'>
          {categories.map(category => (
            <div key={category}>
              <p className='mb-2 text-xs font-medium text-muted-foreground'>{t(category)}</p>
              <div className='space-y-2'>
                {shortcuts.flatMap(shortcut =>
                  shortcut.category !== category
                    ? []
                    : [
                        <div
                          key={shortcut.id}
                          // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from row data
                          data-pw={`shortcut-item-${shortcut.id}`}
                          className='flex items-center justify-between'
                        >
                          <span className='text-sm text-foreground'>{t(shortcut.description)}</span>
                          <Kbd className='ml-4 shrink-0'>{formatShortcut(shortcut, isMac)}</Kbd>
                        </div>,
                      ],
                )}
              </div>
            </div>
          ))}
        </div>

        {viewAllLink ? (
          <div className='border-t pt-3'>
            <Link
              href='/article/keyboard-shortcuts'
              data-pw='view-all-shortcuts-link'
              className='text-xs text-muted-foreground hover:text-foreground'
              onClick={() => onOpenChange(false)}
              prefetch={false}
            >
              {t('extracted.components.keyboardShortcutsDialog.viewAllShortcuts_8576e656')}
            </Link>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
