import type { UiLocale } from '@ts-shared/languages/ui-locales'
import { createTranslator, type Translator } from '@ts-shared/ui-messages'
import { catalogTreeFromLeaves } from '@ts-shared/ui-messages/catalog-tree'
import { ERROR_PAGE_MESSAGES } from './error-page-messages.generated.mts'

/**
 * Translator for the root error pages. Its text ships with the page, because an error page often
 * appears when the API that serves every other page's text is the thing that failed.
 */
export function errorPageTranslator(locale: UiLocale): Translator {
  return createTranslator(locale, catalogTreeFromLeaves(ERROR_PAGE_MESSAGES[locale]))
}
