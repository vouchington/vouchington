import { readFileSync } from 'node:fs'

import picomatch from 'picomatch'
import { parse as load } from 'yaml'

const allFilters = load(readFileSync('.github/ci-path-filters.yml', 'utf8')) as Record<
  string,
  string[]
>

export const primaryPathFilters = Object.fromEntries(
  Object.entries(allFilters).filter(([name]) => !name.startsWith('runtime-')),
)

export const runtimePathFilters = Object.fromEntries(
  Object.entries(allFilters).flatMap(([name, globs]) =>
    name.startsWith('runtime-') ? [[name.slice('runtime-'.length), globs]] : [],
  ),
)

const deployPathFilters = load(
  readFileSync('.github/main-deploy-path-filters.yml', 'utf8'),
) as Record<string, string[]>

/** Whether a change to `path` deploys `area`, as dorny/paths-filter decides with `every`. */
export function deploysOnChange(area: string, path: string): boolean {
  const globs = deployPathFilters[area]
  if (!globs) throw new Error(`missing ${area} deploy path filter`)
  return globs.every(glob => picomatch.isMatch(path, glob, { dot: true }))
}

/** Evaluates GitHub Actions `on.<event>.paths` ordered include/exclude globs for one file path. */
export function matchesWorkflowPaths(globs: readonly string[], path: string): boolean {
  let matched = false
  for (const glob of globs) {
    if (glob.startsWith('!')) {
      if (picomatch.isMatch(path, glob.slice(1), { dot: true })) matched = false
    } else if (picomatch.isMatch(path, glob, { dot: true })) {
      matched = true
    }
  }
  return matched
}
