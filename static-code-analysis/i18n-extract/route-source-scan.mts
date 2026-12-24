import { stringLiterals } from 'no-mistakes'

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
const ALIAS_PATTERN = `(?:${ALIAS_NAMESPACES.join('|')})\\.(?:[A-Za-z0-9_]+\\.)*[A-Za-z0-9_]+`

/** Web catalog aliases written as whole string literals, by the file that holds them. */
export async function quotedAliasesByFile(
  repoRoot: string,
  files: Iterable<string>,
): Promise<Map<string, Set<string>>> {
  const aliases = new Map<string, Set<string>>()
  const [first, ...rest] = new Set([...files].filter(file => /\.[cm]?[jt]sx?$/.test(file)))
  if (!first) return aliases
  const { literals, incompleteFiles } = await stringLiterals({
    root: repoRoot,
    files: [first, ...rest],
    pattern: ALIAS_PATTERN,
  })
  if (incompleteFiles.length > 0) {
    throw new Error(
      `Could not read string literals:\n${incompleteFiles
        .map(({ file, reason, message }) => `${file}: ${reason}: ${message}`)
        .join('\n')}`,
    )
  }
  for (const { file, value } of literals) {
    const fileAliases = aliases.get(file) ?? new Set<string>()
    fileAliases.add(value)
    aliases.set(file, fileAliases)
  }
  return aliases
}

export function assertScannableWebAliases(aliases: Iterable<string>): void {
  const namespaces = new Set([...aliases].map(alias => alias.split('.')[0] ?? ''))
  if (namespaces.size === 0) throw new Error('No web catalog aliases found')
  const unscanned = [...namespaces]
    .filter(namespace => !ALIAS_NAMESPACES.includes(namespace))
    .toSorted()
  if (unscanned.length > 0) {
    throw new Error(`Web catalog namespaces are not scanned: ${unscanned.join(', ')}`)
  }
}
