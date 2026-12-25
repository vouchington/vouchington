import { resolvePublicLocalizationBatch } from '@services/localization/resolve'
import type { UiLocale } from '@ts-shared/languages/ui-locales'

export type Translate = (key: string) => string

/** Plain catalog copy for a Markdown document. */
export function markdownCopy(locale: UiLocale, selectors: string[]): Translate {
  const { messages } = resolvePublicLocalizationBatch({
    consumer: 'web',
    locales: [locale],
    selectors,
  })
  return key => {
    const message = messages[key]
    if (typeof message !== 'string') throw new TypeError(`Expected plain catalog copy for ${key}`)
    return message
  }
}
