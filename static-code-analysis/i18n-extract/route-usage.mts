import type { DependencyResult } from 'no-mistakes'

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

/** Union the aliases of a route's own files and everything they depend on. */
export function dependencyAliases(
  rootFiles: readonly string[],
  result: DependencyResult,
  aliasesByFile: ReadonlyMap<string, ReadonlySet<string>>,
): Set<string> {
  return new Set(
    [...rootFiles, ...dependencyPaths(result)].flatMap(file => [
      ...(aliasesByFile.get(file) ?? []),
    ]),
  )
}
