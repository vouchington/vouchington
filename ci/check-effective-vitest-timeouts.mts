import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { relative, sep } from 'node:path'
import { createVitest, type Vitest } from 'vitest/node'
import {
  assertCanonicalRootVitestConfig,
  effectiveTimeoutCap,
} from 'vouchington-tooling/vitest-effective-timeout'

const root = process.cwd()
let context: Vitest | undefined
let failure: AggregateError | undefined
let projects: string[] = []
const requiredTests = new Set([
  '.husky/husky-hooks.test.mts',
  '.husky/post-checkout.test.mts',
  'backend/test-helpers/post-search-query-syntax.test.mts',
  'backend/test-helpers/dynamic-config.test.mts',
])
const collectedTests = new Set<string>()
try {
  const rootConfigs = execFileSync('git', ['ls-files', '-z', '--', ':(top,glob)vitest.config.*'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 4000,
  })
    .split('\0')
    .filter(Boolean)
  assertCanonicalRootVitestConfig(rootConfigs)
  context = await createVitest({ root, watch: false, run: true, reporters: [] })
  projects = context.projects.map(project => {
    const guards = project.viteConfig.plugins.filter(
      plugin => plugin.name === effectiveTimeoutCap({ maxTimeoutMs: 5_000 }).name,
    )
    assert.equal(guards.length, 1, project.name)
    for (const field of ['testTimeout', 'hookTimeout'] as const) {
      const value = project.config[field]
      assert.equal(value, 5_000, `${project.name}: resolved ${field}=${value}`)
    }
    assert.equal(project.browser, undefined, project.name)
    return project.name
  })
  // A multi-project CI run can pass while silently collecting an important test in no project.
  const globbed = await Promise.all(context.projects.map(project => project.globTestFiles()))
  for (const { testFiles } of globbed) {
    for (const file of testFiles) {
      const repositoryPath = relative(root, file).split(sep).join('/')
      if (requiredTests.has(repositoryPath)) collectedTests.add(repositoryPath)
    }
  }
  for (const file of requiredTests) {
    assert.ok(collectedTests.has(file), `${file} must be collected by a CI project`)
  }
  assert.ok(projects.length > 0)
} catch (err) {
  failure = new AggregateError([err], 'Root timeout admission failed', { cause: err })
} finally {
  try {
    await context?.close()
  } catch (err) {
    const errors = failure ? [failure.cause, err] : [err]
    failure = new AggregateError(errors, 'Root timeout admission failed', { cause: errors[0] })
  }
}
if (failure) throw failure

// Config-only probe must never import application globalSetup modules or start tests. The root
// plugin is inherited by every project (asserted above), so one unfiltered probe proves the cap.
let selected: Vitest | undefined
let rejected = false
let rejection: unknown
try {
  selected = await createVitest({
    root,
    testTimeout: 5_001,
    reporters: [],
    watch: false,
    run: true,
  })
} catch (err) {
  rejected = true
  rejection = err
}
try {
  await selected?.close()
} catch (err) {
  throw new AggregateError([err], 'Root probe close failed', { cause: err })
}
assert.equal(rejected, true, 'root cap must reject testTimeout 5001')
assert.ok(String(rejection).includes('effective testTimeout'), String(rejection))
assert.ok(String(rejection).includes('received 5001'), String(rejection))
process.stdout.write(`${JSON.stringify({ selectedProjects: projects })}\n`)
