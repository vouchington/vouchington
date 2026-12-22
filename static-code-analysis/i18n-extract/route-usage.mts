import { readFile } from 'node:fs/promises'
import type { DependencyResult } from 'no-mistakes'
import { quotedAliasesFromText } from './route-source-scan.mts'

export function dependencyResult(report: unknown, label: string): DependencyResult {
  const result =
    report &&
    typeof report === 'object' &&
    'type' in report &&
    report.type === 'dependencies' &&
    'result' in report
      ? report.result
      : undefined
  if (!result || typeof result !== 'object' || !('files' in result))
    throw new Error(`Missing dependency report for ${label}`)
  return result as DependencyResult
}

export function dependencyPaths(result: DependencyResult): string[] {
  return result.files
    .map(entry => entry.path)
    .filter((file): file is string => typeof file === 'string')
}

export async function scanDependencyResult(
  repoRoot: string,
  rootFiles: string[],
  result: DependencyResult,
  textCache = new Map<string, Promise<string>>(),
): Promise<Set<string>> {
  const paths = result.files
    .map(entry => entry.path)
    .filter((value): value is string => typeof value === 'string')
  const aliases = new Set<string>()
  for (const relativePath of new Set([...rootFiles, ...paths])) {
    if (!/\.[cm]?[jt]sx?$/.test(relativePath)) continue
    let textPromise = textCache.get(relativePath)
    if (!textPromise) {
      textPromise = readFile(`${repoRoot}/${relativePath}`, 'utf8')
      textCache.set(relativePath, textPromise)
    }
    // oxlint-disable-next-line no-await-in-loop -- scans share one text cache and accumulate aliases in file order
    const text = await textPromise
    for (const alias of quotedAliasesFromText(text)) aliases.add(alias)
  }
  return aliases
}
