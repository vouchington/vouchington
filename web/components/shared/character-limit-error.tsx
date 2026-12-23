'use client'

import { codePointLength } from '@ts-shared/utils/validation-core'
import { useTranslations } from '@/lib/i18n/use-translations'

/**
 * Says that a text is too long, counting as the server does. `maxLength` counts most emoji as two
 * characters and cuts a pasted text without saying so.
 */
export function CharacterLimitError({
  id,
  value,
  max,
}: {
  /** Name it in the field's `aria-describedby`. */
  id: string
  value: string
  max: number
}) {
  const t = useTranslations()
  const count = codePointLength(value.trim())
  if (count <= max) return null
  return (
    <p
      id={id}
      className='text-sm text-destructive'
    >
      <span role='alert'>{t('shared.characterLimit', { max })}</span>{' '}
      <span aria-hidden='true'>
        ({count} / {max})
      </span>
    </p>
  )
}
