import { readFileSync } from 'node:fs'
import { SUPPORTED_UI_LOCALES, type UiLocale } from '@ts-shared/languages/ui-locales'

const CATALOG = new URL('../localization/catalog/', import.meta.url)

/** Message groups that the root error pages read. */
const ERROR_PAGE_GROUPS = [
  'extracted.api.errorHelpers.',
  'extracted.app.error.',
  'extracted.app.globalError.',
]

interface AliasRow {
  consumer: string
  alias: string
  copyId: string
}

interface TranslationRow {
  id: string
  value: unknown
}

export type ErrorPageMessages = Record<UiLocale, Record<string, string>>

/** Picks the error pages' text from the catalog and fails the build when any of it is missing. */
export function errorPageMessagesFrom(
  aliases: readonly AliasRow[],
  translationsFor: (locale: UiLocale) => readonly TranslationRow[],
): ErrorPageMessages {
  const rows = aliases.filter(
    ({ consumer, alias }) =>
      consumer === 'web' && ERROR_PAGE_GROUPS.some(group => alias.startsWith(group)),
  )
  for (const group of ERROR_PAGE_GROUPS) {
    if (!rows.some(({ alias }) => alias.startsWith(group)))
      throw new Error(`The catalog has no ${group}* text for the error pages`)
  }
  return Object.fromEntries(
    SUPPORTED_UI_LOCALES.map(locale => {
      const values = new Map(translationsFor(locale).map(({ id, value }) => [id, value]))
      const messages = rows.map(({ alias, copyId }) => {
        const value = values.get(copyId)
        if (typeof value !== 'string')
          throw new TypeError(`Error page text ${alias} needs a plain ${locale} translation`)
        return [alias, value]
      })
      return [locale, Object.fromEntries(messages)]
    }),
  ) as ErrorPageMessages
}

function readCatalogFile(path: string): unknown {
  return JSON.parse(readFileSync(new URL(path, CATALOG), 'utf8'))
}

export function readErrorPageMessages(): ErrorPageMessages {
  return errorPageMessagesFrom(
    readCatalogFile('aliases.json') as AliasRow[],
    locale =>
      readCatalogFile(
        `translations/${locale === 'en' ? 'en-US' : locale}.json`,
      ) as TranslationRow[],
  )
}

export function renderErrorPageMessages(messages: ErrorPageMessages): string {
  return [
    '// GENERATED FILE - not committed. Written by web/generate-error-page-messages.mts.',
    `export const ERROR_PAGE_MESSAGES = ${JSON.stringify(messages, null, 2)}`,
    '',
  ].join('\n')
}
