import { readFileSync } from 'node:fs'

const EN_US_TRANSLATIONS = new URL(
  '../../localization/catalog/translations/en-US.json',
  import.meta.url,
)

export type CatalogRow = Readonly<{ id: string; value: unknown }>

export function readEnUsRows(): readonly CatalogRow[] {
  return JSON.parse(readFileSync(EN_US_TRANSLATIONS, 'utf8')) as CatalogRow[]
}

function hasEmDash(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('—')
  if (typeof value === 'object' && value !== null) return Object.values(value).some(hasEmDash)
  return false
}

/** Throws when an en-US catalog string, including each plural form, contains an em-dash (Voucha brand voice). */
export function assertNoEmDash(rows: readonly CatalogRow[]): void {
  const offenders = rows.filter(row => hasEmDash(row.value))
  if (offenders.length === 0) return
  const ids = offenders.map(row => `  ${row.id}`).join('\n')
  throw new Error(
    `en-US catalog strings must not contain an em-dash. Rewrite with a period, colon or comma ` +
      `(see .agents/skills/voucha-brand/SKILL.md):\n${ids}`,
  )
}
