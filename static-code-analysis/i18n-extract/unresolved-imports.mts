import type { ResolveCheckBatchResult, ResolveCheckImport } from 'no-mistakes'

export type UnresolvedImportExclusion = {
  file: string
  specifier: string
  reason: string
}

/** Reviewed exceptions only. Each entry needs a reason. */
export const UNRESOLVED_IMPORT_EXCLUSIONS: readonly UnresolvedImportExclusion[] = [
  {
    file: 'web/lib/i18n/localization-selectors.ts',
    specifier: './route-selectors.generated.mts',
    reason:
      'Not committed: no-mistakes leaves ignored files out (jongleberry/no-mistakes#8682). It holds no message keys.',
  },
  {
    file: 'web/lib/i18n/error-page-translator.ts',
    specifier: './error-page-messages.generated.mts',
    reason:
      'Not committed: no-mistakes leaves ignored files out (jongleberry/no-mistakes#8682). The error pages name the message keys they use.',
  },
]

export function asResolveCheckBatch(result: unknown): ResolveCheckBatchResult | undefined {
  if (result === undefined || result === null || typeof result !== 'object') return undefined
  if (!('results' in result) || !Array.isArray(result.results)) return undefined
  return result as ResolveCheckBatchResult
}

export function isComputedImportExcluded(
  file: string,
  exclusions: readonly UnresolvedImportExclusion[] = UNRESOLVED_IMPORT_EXCLUSIONS,
): boolean {
  return exclusions.some(entry => entry.file === file && entry.specifier === 'computed')
}

export function isLocalSpecifier(specifier: string): boolean {
  return specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('@/')
}

function isComputedImport(imported: ResolveCheckImport): boolean {
  return imported.computed
}

function shouldReportUnresolved(imported: ResolveCheckImport): boolean {
  if (imported.status === 'external' || imported.status === 'resolved') return false
  return isComputedImport(imported) || isLocalSpecifier(imported.specifier)
}

export function unresolvedImportFailures(
  result: unknown,
  exclusions: readonly UnresolvedImportExclusion[] = UNRESOLVED_IMPORT_EXCLUSIONS,
): string[] {
  const batch = asResolveCheckBatch(result)
  if (batch === undefined) return ['resolveCheck report missing']
  const failures: string[] = []
  for (const fileResult of batch.results) {
    for (const imported of fileResult.imports) {
      if (!shouldReportUnresolved(imported)) continue
      if (
        (isComputedImport(imported) && isComputedImportExcluded(fileResult.file, exclusions)) ||
        exclusions.some(
          entry => entry.file === fileResult.file && entry.specifier === imported.specifier,
        )
      ) {
        continue
      }
      const detail = isComputedImport(imported) ? `${imported.status}, computed` : imported.status
      failures.push(`${fileResult.file}: ${imported.specifier} (${detail})`)
    }
  }
  return failures
}

export function assertResolvedImports(
  result: unknown,
  exclusions: readonly UnresolvedImportExclusion[] = UNRESOLVED_IMPORT_EXCLUSIONS,
): void {
  const failures = unresolvedImportFailures(result, exclusions)
  if (failures.length === 0) return
  throw new Error(`Unresolved reachable imports:\n${failures.join('\n')}`)
}
