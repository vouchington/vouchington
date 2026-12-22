/** First segment of every web catalog alias. A quoted token under any other namespace is never
 * scanned, so its copy would reach no route or chrome selector. The route-selector CLI validates
 * every web catalog namespace before discovering routes. */
const ALIAS_NAMESPACES = [
  'common',
  'copyright',
  'evals',
  'extracted',
  'moderation',
  'nav',
  'notifications',
  'settings',
  'shared',
]
const ALIAS_BODY = `(?:${ALIAS_NAMESPACES.join('|')})\\.(?:[A-Za-z0-9_]+\\.)*[A-Za-z0-9_]+`
const QUOTED_ALIAS_RE = new RegExp(`['"\`](${ALIAS_BODY})['"\`]`, 'g')

export function quotedAliasesFromText(text: string): Set<string> {
  const aliases = new Set<string>()
  for (const match of text.matchAll(QUOTED_ALIAS_RE)) {
    const alias = match[1]
    if (alias) aliases.add(alias)
  }
  return aliases
}

export function assertScannableWebAliases(aliases: Iterable<string>): void {
  const namespaces = new Set([...aliases].map(alias => alias.split('.')[0] ?? ''))
  if (namespaces.size === 0) throw new Error('No web catalog aliases found')
  const unscanned = [...namespaces]
    .filter(namespace => {
      const representative = `${namespace}.page.title`
      return !quotedAliasesFromText(`t('${representative}')`).has(representative)
    })
    .toSorted()
  if (unscanned.length > 0) {
    throw new Error(`Web catalog namespaces are not scanned: ${unscanned.join(', ')}`)
  }
}
