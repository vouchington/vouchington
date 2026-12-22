import type { Translator } from '@ts-shared/ui-messages'

/** Code-keyed copy for landing page saves the server refuses. The API contract is the code. */
export function landingPageDisplayMessages(t: Translator): Readonly<Record<string, string>> {
  return { LANDING_PAGE_SLUG_TAKEN: t('extracted.api.landingPageMessages.slugTaken_f237ba04') }
}
