// Run with the same Bun and AOT options as the backend smoke binaries.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildExecutable } from './compile-backend-binaries.mts'
import { assertInstalledUndici } from './compile-undici.mts'

async function compileFixture(dir: string, name: string, specifier: string) {
  const entry = join(dir, `${name}.mjs`)
  writeFileSync(
    entry,
    `import assert from 'node:assert/strict'
import { Agent } from '${specifier}'
const agent = new Agent()
assert.equal(typeof agent.compose, 'function', 'missing undici dispatcher composition')
assert.equal(typeof agent.close, 'function', 'missing undici dispatcher cleanup')
await agent.close()
`,
  )
  const { metafile } = await buildExecutable(entry, join(dir, name), [])
  assert(metafile, `missing Bun metafile for ${specifier}`)
  return metafile.inputs
}

const dir = mkdtempSync(join(tmpdir(), 'undici-'))
try {
  // Use the shared HTTP utilities’ production dependency without writing to the checkout.
  symlinkSync(
    join(import.meta.dirname, '../../modules/utils/node_modules'),
    join(dir, 'node_modules'),
    'dir',
  )
  const builtin = await compileFixture(dir, 'builtin', 'undici')
  assert.throws(
    () => assertInstalledUndici('builtin', builtin),
    /builtin would use Bun's built-in undici/,
  )

  const installed = await compileFixture(dir, 'installed', 'undici/index.js')
  assert(
    Object.keys(installed).some(path => path.endsWith('/undici/index.js')),
    'missing installed undici input',
  )
  assertInstalledUndici('installed', installed)
  // The metafile checks resolution. Exercise the dispatcher in the actual AOT runtime too.
  execFileSync(join(dir, 'installed'), { stdio: 'inherit' })
} finally {
  rmSync(dir, { recursive: true, force: true })
}
