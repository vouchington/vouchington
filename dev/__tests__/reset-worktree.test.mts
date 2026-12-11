import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmod,
  cp,
  mkdir,
  mkdtempDisposable,
  readFile,
  realpath,
  stat,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it, onTestFinished } from 'vitest'

const execFileAsync = promisify(execFile)
const devDir = fileURLToPath(new URL('..', import.meta.url))
const toolingWorktreeDir = join(devDir, '../node_modules/vouchington-tooling/scripts/worktree')

const generatedPaths = ['dist', 'web/.next', 'coverage', 'test-report.junit.xml']
const gitEnv = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_AUTHOR_EMAIL: 'tests+reset@voucha.ai',
  GIT_AUTHOR_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'tests+reset@voucha.ai',
  GIT_COMMITTER_NAME: 'Test',
}

async function git(cwd: string, ...args: string[]) {
  return (await execFileAsync('git', ['-C', cwd, ...args], { env: { ...process.env, ...gitEnv } }))
    .stdout
}

async function exists(path: string) {
  return stat(path)
    .then(() => true)
    .catch(() => false)
}

async function writeStub(root: string, name: string, body: string) {
  const path = join(root, 'dev', name)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `#!/usr/bin/env bash\n${body}\n`)
  await chmod(path, 0o755)
}

async function prepareHooks(checkout: string, commandLog: string) {
  await mkdir(join(checkout, 'dev/lib'), { recursive: true })
  for (const file of [
    'reset-worktree-hooks.sh',
    'worktree-resource-env.sh',
    'db-name-from-url.sh',
    'refuse-on-main.sh',
  ]) {
    await cp(join(devDir, 'lib', file), join(checkout, 'dev/lib', file))
  }
  await writeStub(checkout, 'teardown', `printf 'teardown %s\\n' "$*" >> '${commandLog}'`)
}

async function makeCheckout(root: string, commandLog: string) {
  const origin = join(root, 'origin.git')
  const checkout = join(root, 'checkout')
  await prepareHooks(checkout, commandLog)
  await cp(join(devDir, 'reset-worktree'), join(checkout, 'dev/reset-worktree'))
  await chmod(join(checkout, 'dev/reset-worktree'), 0o755)
  await writeStub(checkout, 'initialize', `printf 'initialize %s\\n' "$*" >> '${commandLog}'`)
  await writeFile(
    join(checkout, '.gitignore'),
    ['.env', '.valkey-port', '.local/', 'node_modules/', ...generatedPaths, ''].join('\n'),
  )
  await git(checkout, 'init', '-b', 'main')
  await git(checkout, 'add', '.')
  await git(checkout, 'commit', '-m', 'seed')
  await git(checkout, 'clone', '--bare', '.', origin)
  await git(checkout, 'remote', 'add', 'origin', origin)
  await cp(
    toolingWorktreeDir,
    join(checkout, 'node_modules/vouchington-tooling/scripts/worktree'),
    {
      recursive: true,
    },
  )
  for (const path of generatedPaths) {
    await mkdir(dirname(join(checkout, path)), { recursive: true })
    await writeFile(join(checkout, path), 'generated')
  }
  return checkout
}

function withFixture(run: (root: string, commandLog: string) => Promise<void>) {
  return () => {
    const finished = (async () => {
      await using fixture = await mkdtempDisposable(join(tmpdir(), 'voucha-reset-worktree-'))
      const root = await realpath(fixture.path)
      await run(root, join(root, 'commands.log'))
    })()
    // Vitest can time out while a subprocess is still writing. Disposal belongs to the
    // running test body, and its finish hook joins that body before the next test starts.
    onTestFinished(async () => {
      await Promise.allSettled([finished])
    })
    return finished
  }
}

async function writeEnv(checkout: string, worktreeDir: string) {
  await writeFile(
    join(checkout, '.env'),
    `export DATABASE_URL=postgres://localhost/voucha-test
export VALKEY_CONTAINER=voucha-valkey-test
export WORKTREE_DIR=${worktreeDir}
`,
  )
  await writeFile(join(checkout, '.valkey-port'), '6379\n')
}

async function reset(checkout: string) {
  const { stdout } = await execFileAsync('bash', [join(checkout, 'dev/reset-worktree')], {
    cwd: checkout,
    env: { ...process.env, ...gitEnv },
  })
  return stdout
}

async function runPreHook(checkout: string) {
  const { stdout } = await execFileAsync(
    'bash',
    [join(checkout, 'dev/lib/reset-worktree-hooks.sh'), 'pre'],
    { cwd: checkout },
  )
  return stdout
}

async function readLog(commandLog: string) {
  return readFile(commandLog, 'utf8').catch(() => '')
}

describe('reset-worktree product hooks', () => {
  it(
    'tears down owned resources, removes generated output and session files, then reinitializes',
    withFixture(async (root, commandLog) => {
      const checkout = await makeCheckout(root, commandLog)
      const hash = createHash('sha256').update(checkout).digest('hex').slice(0, 12)
      await writeEnv(checkout, `d${hash}`)

      const stdout = await reset(checkout)

      const log = await readLog(commandLog)
      expect(log.indexOf('teardown --yes')).toBeGreaterThanOrEqual(0)
      expect(log.indexOf('teardown --yes')).toBeLessThan(log.indexOf('initialize monorepo'))
      for (const path of generatedPaths) expect(await exists(join(checkout, path))).toBe(false)
      expect(await exists(join(checkout, '.env'))).toBe(true)
      expect((await git(checkout, 'branch', '--show-current')).trim()).toMatch(
        /^reset-[0-9a-f]{8}$/,
      )
      expect(stdout).toContain('Worktree reset complete')
    }),
  )

  it(
    'skips teardown when .env belongs to another worktree',
    withFixture(async (checkout, commandLog) => {
      await prepareHooks(checkout, commandLog)
      await writeEnv(checkout, 'other-worktree')

      const stdout = await runPreHook(checkout)

      expect(stdout).toContain('not initialized for this worktree; skipping teardown')
      expect(await readLog(commandLog)).not.toContain('teardown')
    }),
  )

  it(
    'skips teardown when the worktree was never initialized',
    withFixture(async (checkout, commandLog) => {
      await prepareHooks(checkout, commandLog)

      const stdout = await runPreHook(checkout)

      expect(stdout).toContain('never initialized')
      expect(await readLog(commandLog)).not.toContain('teardown')
    }),
  )
})
