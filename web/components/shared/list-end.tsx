'use client'

import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { useTranslations } from '@/lib/i18n/use-translations'

/**
 * Takes the keyboard focus where the last button of a list was. Render it only once that button is
 * gone. It leaves the focus alone when something else has it.
 */
export function ListEnd({ label }: { label?: string }) {
  const t = useTranslations()
  return (
    <p
      ref={focusIfLost}
      tabIndex={-1}
      className='sr-only'
      data-focus-list-end
    >
      {label ?? t('shared.listEnd')}
    </p>
  )
}
