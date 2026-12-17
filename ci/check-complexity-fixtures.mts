import assert from 'node:assert/strict'
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { check, resolveConfig } from 'no-mistakes'
import { staticCommands } from './ci-local/static-commands.mts'
import { runChecks } from '../dev/run-no-mistakes.mts'
import pkg from '../package.json' with { type: 'json' }

const config = await resolveConfig({ root: process.cwd(), view: 'declared' })
const rules = config.rules?.filter(rule => rule.rule === 'complexity')
assert.equal(rules?.length, 1)
assert.equal(rules?.[0]?.severity, 'error')
assert.equal(pkg.scripts['no-mistakes'], 'node dev/run-no-mistakes.mts')
assert.equal(
  staticCommands.find(item => item.description === 'no-mistakes')?.command,
  'pnpm run no-mistakes',
)
const checks = config.checks
assert.ok(checks && typeof checks === 'object' && !Array.isArray(checks))
assert.ok(Array.isArray(checks.commands))
assert.deepEqual(
  checks.commands.find(
    item =>
      item && typeof item === 'object' && !Array.isArray(item) && item.name === 'no-mistakes-rules',
  ),
  {
    name: 'no-mistakes-rules',
    command: ['pnpm', 'run', 'no-mistakes'],
    fileArgs: 'none',
    always: true,
  },
)
// The workflow policy checks this same static selector in GitHub Actions.
let selected = false
runChecks([], false, args => {
  assert.deepEqual(args.slice(args.indexOf('check')), [
    'check',
    '--skip',
    'requires:schemaCatalogPath',
  ])
  selected = true
  return 0
})

assert.ok(selected)

using scratch = mkdtempDisposableSync(join(tmpdir(), 'complexity-'))
function write(file: string, source: string) {
  writeFileSync(join(scratch.path, file), source)
}
for (const folder of ['backend', 'web', 'static-code-analysis'])
  mkdirSync(join(scratch.path, folder))
write('.no-mistakes.yml', JSON.stringify({ rules }))
function helpers(count: number) {
  return Array.from({ length: count }, (_, i) => `export function get${i}() { return ${i} }`).join(
    '\n',
  )
}
write(
  'static-code-analysis/complexity-baseline.json',
  JSON.stringify({
    version: 1,
    entries: [],
    fileTotals: ['legacy', 'growth', 'stale'].map(name => ({
      file: `backend/${name}.mts`,
      max: 49,
    })),
  }),
)
write('backend/legacy.mts', helpers(49))
write('backend/growth.mts', helpers(50))
write('backend/stale.mts', helpers(48))
write('web/new.tsx', helpers(49))
write('web/pass.tsx', helpers(48))
write('web/ignored.test.tsx', helpers(49))
const branches = Array.from({ length: 30 }, (_, i) => `if(n===${i}) return ${i};`).join('')
write('backend/dispatch.mts', `export function dispatch(n:number) {${branches}}`)
const report = await check({ root: scratch.path, skip: ['requires:schemaCatalogPath'] })
assert.deepEqual(
  report.rules.map(({ file, message }) => [file, message]),
  [
    [
      'backend/dispatch.mts',
      'function `dispatch` has cyclomatic complexity 31 which exceeds threshold 30; split into smaller helpers or simplify branching',
    ],
    [
      'backend/growth.mts',
      'file cyclomatic complexity 50 exceeds baseline limit 49. Top contributors: `get0` (1), `get1` (1), `get10` (1). Simplify branching or move independent responsibilities to another file',
    ],
    [
      'static-code-analysis/complexity-baseline.json',
      'stale baseline entry for file `backend/stale.mts`: file complexity 48 is within fileMax 48. Remove the entry from the complexity baseline',
    ],
    [
      'web/new.tsx',
      'file cyclomatic complexity 49 exceeds fileMax 48. Top contributors: `get0` (1), `get1` (1), `get10` (1). Simplify branching or move independent responsibilities to another file',
    ],
  ],
)
