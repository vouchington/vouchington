import type { Metadata } from 'next'
import type { MessageKey } from '@ts-shared/ui-messages'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createNoIndexMetadata } from './metadata'

/** Builds `generateMetadata` for a page whose tab title is one catalog message. */
export function translatedNoIndexMetadata(title: MessageKey): () => Promise<Metadata> {
  return async () => {
    const t = await getTranslations()
    return createNoIndexMetadata(t(title))
  }
}
