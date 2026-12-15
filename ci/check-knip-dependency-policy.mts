import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'

import { parse as parseJsonc } from 'jsonc-parser'
import { parse as parseYaml } from 'yaml'
import { workflowStepScript } from './workflow-step-script.mts'

import {
  allowedWorkspaceIgnoreDependencies,
  foreignEvidenceFiles,
  ignoredDependencyImportPattern,
  PHANTOM_REFERENCE_FILE_NAME,
  type KnipConfig,
} from './knip-dependency-policy.mts'

/** Live tracked-source inspection belongs to dedicated static CI. */
export function checkKnipDependencyPolicy(
  root: string,
  allowedDependencies = allowedWorkspaceIgnoreDependencies,
): void {
  const files = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean)
    .toSorted()
  const config = parseJsonc(readFileSync(join(root, 'knip.jsonc'), 'utf8')) as KnipConfig
  const ownPath = relative(root, import.meta.filename)
  const contentCache = new Map<string, string | undefined>()
  const readTracked = (path: string): string | undefined => {
    if (contentCache.has(path)) return contentCache.get(path)
    try {
      const source = readFileSync(join(root, path), 'utf8')
      let content = source
      if (path.startsWith('.github/workflows/') && /\.ya?ml$/.test(path)) {
        const workflow = parseYaml(source) as {
          jobs?: Record<string, { steps?: Array<{ run?: string }> }>
        }
        const scripts = Object.values(workflow?.jobs ?? {}).flatMap(job =>
          (job.steps ?? []).flatMap(step =>
            step.run
              ? [
                  workflowStepScript(step.run, script => {
                    assert(
                      files.includes(script),
                      `Knip evidence script must be tracked: ${script}`,
                    )
                    const body = readTracked(script)
                    assert(body !== undefined, `Knip evidence script is missing: ${script}`)
                    return body
                  }),
                ]
              : [],
          ),
        )
        content = [source, ...scripts].join('\n')
      }
      contentCache.set(path, content)
      return content
    } catch (err) {
      const code = err !== null && typeof err === 'object' && 'code' in err ? err.code : undefined
      if (code !== 'EISDIR' && code !== 'ENOENT') throw err
      contentCache.set(path, undefined)
      return undefined
    }
  }
  const matching = (pattern: RegExp, candidates: readonly string[], workspace?: string) =>
    candidates.filter(path => {
      if (path === ownPath || (workspace && !path.startsWith(`${workspace}/`))) return false
      const content = readTracked(path)
      return content === undefined ? false : pattern.test(content)
    })

  assert.deepEqual(
    files.filter(path => basename(path) === PHANTOM_REFERENCE_FILE_NAME),
    [],
  )
  assert.deepEqual(config.ignoreDependencies ?? [], [])
  const actualIgnores = Object.entries(config.workspaces ?? {})
    .flatMap(([workspace, entry]) =>
      entry.ignoreDependencies === undefined
        ? []
        : [[workspace, entry.ignoreDependencies.toSorted()] as const],
    )
    .toSorted(([left], [right]) => left.localeCompare(right))
  const expectedIgnores = [...allowedDependencies.entries()].map(
    ([workspace, allowed]) =>
      [workspace, allowed.map(({ dependency }) => dependency).toSorted()] as const,
  )
  assert.deepEqual(actualIgnores, expectedIgnores)
  assert.deepEqual(foreignEvidenceFiles(files, allowedDependencies), [])

  for (const [workspace, allowed] of allowedDependencies) {
    for (const { dependency, evidenceFiles, evidencePattern } of allowed) {
      assert.deepEqual(matching(evidencePattern, evidenceFiles), evidenceFiles)
      assert.deepEqual(matching(ignoredDependencyImportPattern(dependency), files, workspace), [])
    }
  }
}

if (import.meta.main) checkKnipDependencyPolicy(process.cwd())
