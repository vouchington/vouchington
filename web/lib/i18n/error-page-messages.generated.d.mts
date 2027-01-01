// The module itself is written by web/generate-error-page-messages.mts and not committed. This
// declaration lets type checks and linters run before it exists.
import type { UiLocale } from '@ts-shared/languages/ui-locales'

export declare const ERROR_PAGE_MESSAGES: Readonly<
  Record<UiLocale, Readonly<Record<string, string>>>
>
