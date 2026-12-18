import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  LineCounter,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  type Document,
  type Node,
} from 'yaml'

import { isGhApiWorkflowFile } from './gh-api-shell-quoting.mts'

// A step that runs `mise install` (directly or through ci/mise-install-with-retry.sh) must set
// MISE_GITHUB_TOKEN on the step itself. Without it mise calls the GitHub API anonymously (60
// requests/hour per shared runner IP) and fails on rate-limit 403s (#7001, #7004). A token at job
// or workflow level does not count: the token stays out of later steps. `uses: jdx/mise-action`
// steps are not checked; the action has its own `github_token` input.
const MISE_INSTALL_RE = /mise-install-with-retry\.sh|\bmise\s+install\b/

export type MiseTokenViolation = { line: number }

function runInstallsMise(run: string): boolean {
  // Bash joins a backslash-newline continuation into one logical command line.
  return run
    .replace(/\\\r?\n/g, ' ')
    .split('\n')
    .some(line => !line.trimStart().startsWith('#') && MISE_INSTALL_RE.test(line))
}

function stepViolation(
  step: unknown,
  doc: Document.Parsed,
  lineCounter: LineCounter,
): MiseTokenViolation | null {
  if (!isMap(step)) return null
  const run = step.get('run')
  if (typeof run !== 'string' || !runInstallsMise(run)) return null
  const stepEnv = step.get('env', true)
  const env = isAlias(stepEnv) ? stepEnv.resolve(doc) : stepEnv
  const token = isMap(env) ? env.get('MISE_GITHUB_TOKEN') : undefined
  if (typeof token === 'string' ? token.trim() !== '' : token != null) return null
  const range = (step as Node).range ?? [0]
  return { line: lineCounter.linePos(range[0]).line }
}

export function miseTokenViolations(content: string): MiseTokenViolation[] {
  const lineCounter = new LineCounter()
  const doc = parseDocument(content, { lineCounter })
  if (doc.errors.length > 0) throw doc.errors[0]
  const stepLists: unknown[] = [doc.getIn(['runs', 'steps'], true)]
  const jobs = doc.get('jobs', true)
  if (isMap(jobs)) {
    for (const job of jobs.items) {
      if (isMap(job.value)) stepLists.push(job.value.get('steps', true))
    }
  }
  const violations: MiseTokenViolation[] = []
  for (const steps of stepLists) {
    if (!isSeq(steps)) continue
    for (const step of steps.items) {
      const violation = stepViolation(isScalar(step) ? null : step, doc, lineCounter)
      if (violation) violations.push(violation)
    }
  }
  return violations
}

export function checkMiseGithubTokenGuard(
  repoRoot: string,
  trackedFiles: readonly string[],
): string[] {
  const errors: string[] = []
  for (const file of trackedFiles) {
    if (!isGhApiWorkflowFile(file)) continue
    let violations: MiseTokenViolation[]
    try {
      violations = miseTokenViolations(readFileSync(join(repoRoot, file), 'utf8'))
    } catch (err) {
      errors.push(`::error file=${file}::${file}: invalid YAML (${(err as Error).message})`)
      continue
    }
    for (const { line } of violations) {
      errors.push(
        `::error file=${file},line=${line}::${file}:${line}: step runs mise install without ` +
          'MISE_GITHUB_TOKEN; set it to ${{ github.token }} at step level (anonymous GitHub API ' +
          'calls hit the 60/hour limit, #7001)',
      )
    }
  }
  return errors
}
