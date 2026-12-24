import type { Translator } from '@ts-shared/ui-messages'

let translate: Translator | null = null

/** Error handlers run outside React, so the page shell hands them its translator. */
export function setErrorTranslator(translator: Translator | null): void {
  translate = translator
}

export function getErrorTranslator(): Translator | null {
  return translate
}
