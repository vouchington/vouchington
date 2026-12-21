import { createTranslator, type Translator } from '@ts-shared/ui-messages'
import { catalogTreeForLocale } from '@ts-shared/ui-messages/load-catalog-json'

/** English-bound translator for web tests and stories. */
export const defaultTranslator: Translator = createTranslator('en', catalogTreeForLocale('en'))
