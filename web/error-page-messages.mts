import { readdirSync, readFileSync } from 'node:fs'

// vitest.config.mts loads this module in jobs that do not install web's packages, so it imports none.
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

export type ErrorPageMessages = Record<string, Record<string, string>>

/** Picks the error pages' text; fails on an empty group or a listed string with no plain translation. */
export function errorPageMessagesFrom(
  aliases: readonly AliasRow[],
  translations: ReadonlyMap<string, readonly TranslationRow[]>,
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
    [...translations].map(([locale, translated]) => {
      const values = new Map(translated.map(({ id, value }) => [id, value]))
      const messages = rows.map(({ alias, copyId }) => {
        const value = values.get(copyId)
        if (typeof value !== 'string')
          throw new TypeError(`Error page text ${alias} needs a plain ${locale} translation`)
        return [alias, value]
      })
      return [locale, Object.fromEntries(messages)]
    }),
  )
}

function readCatalogFile(path: string): unknown {
  return JSON.parse(readFileSync(new URL(path, CATALOG), 'utf8'))
}

export function readErrorPageMessages(): ErrorPageMessages {
  const files = readdirSync(new URL('translations/', CATALOG)).filter(file =>
    file.endsWith('.json'),
  )
  return errorPageMessagesFrom(
    readCatalogFile('aliases.json') as AliasRow[],
    new Map(
      files.map(file => {
        const language = file.slice(0, -'.json'.length)
        return [
          language === 'en-US' ? 'en' : language,
          readCatalogFile(`translations/${file}`) as TranslationRow[],
        ]
      }),
    ),
  )
}

export function renderErrorPageMessages(messages: ErrorPageMessages): string {
  return [
    '// GENERATED FILE - not committed. Written by web/generate-error-page-messages.mts.',
    `export const ERROR_PAGE_MESSAGES = ${JSON.stringify(messages, null, 2)}`,
    '',
  ].join('\n')
}
