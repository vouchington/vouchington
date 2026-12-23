import { readFileSync } from 'node:fs'

const LOCALES = ['en-US', 'es', 'fr', 'pt'] as const

export type CatalogRow = Readonly<{ id: string; value: unknown }>

/** Every row of every locale catalog, with the locale prefixed to the id (`es:copy.common.save`). */
export function readCatalogRows(): readonly CatalogRow[] {
  return LOCALES.flatMap(locale => {
    const url = new URL(`../../localization/catalog/translations/${locale}.json`, import.meta.url)
    const rows = JSON.parse(readFileSync(url, 'utf8')) as CatalogRow[]
    return rows.map(row => ({ id: `${locale}:${row.id}`, value: row.value }))
  })
}

function hasEmDash(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('—')
  if (typeof value === 'object' && value !== null) return Object.values(value).some(hasEmDash)
  return false
}

/** Throws when a catalog string in any locale, including each plural form, contains an em-dash (Vouchington brand voice). */
export function assertNoEmDash(rows: readonly CatalogRow[]): void {
  const offenders = rows.filter(row => hasEmDash(row.value))
  if (offenders.length === 0) return
  const ids = offenders.map(row => `  ${row.id}`).join('\n')
  throw new Error(
    `Catalog strings (en-US, es, fr, pt) must not contain an em-dash. Rewrite with a period, colon, comma or parentheses ` +
      `(see .agents/skills/voucha-brand/SKILL.md):\n${ids}`,
  )
}
