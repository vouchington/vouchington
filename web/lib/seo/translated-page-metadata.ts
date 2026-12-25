import type { Metadata } from 'next'
import type { MessageKey } from '@ts-shared/ui-messages'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createPageMetadata } from './metadata'

/** Page metadata in the visitor's language, with the matching Open Graph locale. */
export async function createTranslatedPageMetadata({
  titleKey,
  descriptionKey,
  path,
}: {
  titleKey: MessageKey
  descriptionKey?: MessageKey
  path: string
}): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations(), getResolvedUiLocale()])
  return createPageMetadata({
    title: t(titleKey),
    description: descriptionKey && t(descriptionKey),
    path,
    contentLanguage: locale,
  })
}
