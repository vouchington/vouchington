import { execFile } from 'node:child_process'
import {
  access,
  appendFile,
  chmod,
  constants,
  cp,
  mkdir,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

import { makeInitializeTempDir } from '../test-helpers/initialize.mts'

import { runProcess } from '../test-helpers/run-process.mts'

const execFileAsync = promisify(execFile)
const initializePath = fileURLToPath(new URL('../initialize', import.meta.url))
const devRoot = dirname(initializePath)

async function makeInitializeFixtureRepo() {
  const root = await makeInitializeTempDir('voucha-dev-initialize-main-')

  await mkdir(join(root, 'dev'), { recursive: true })
  await cp(initializePath, join(root, 'dev', 'initialize'))
  await writeFile(join(root, 'host-storage-stub.mjs'), '')
  await cp(join(devRoot, 'lib'), join(root, 'dev', 'lib'), { recursive: true })
  await cp(
    join(devRoot, '../.github/actions/build-backend-images/s3-test-buckets.env'),
    join(root, 'voucha.env'),
  )
  await execFileAsync('git', ['init'], { cwd: root })

  return root
}

// A login shell per command costs more than the initializer run it prepares, and it can answer
// with a version-manager shim that does not work under the fixture HOME.
async function findExecutable(command: string) {
  if (command === 'node') return process.execPath

  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const candidate = join(dir, command)
    try {
      await access(candidate, constants.X_OK)
      return candidate
    } catch {
      // Not in this PATH directory.
    }
  }
  throw new Error(`${command} is not on PATH`)
}

async function makePathBin(commands: string[]) {
  const bin = await makeInitializeTempDir('voucha-dev-initialize-bin-')

  for (const command of commands) {
    if (command === 'df') {
      await writeFile(
        join(bin, 'df'),
        '#!/bin/bash\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfixture 20000000 0 10000000 0%% /\\n"\n',
      )
      await chmod(join(bin, 'df'), 0o755)
      continue
    }
    await symlink(await findExecutable(command), join(bin, command))
  }

  return bin
}

async function writeCacheSentinels(root: string) {
  const wranglerState = join(root, 'cloudflare-worker', '.wrangler', 'state')
  const wranglerRuntime = join(root, 'cloudflare-worker', '.wrangler', 'runtime')
  const nextCache = join(root, 'web', '.next', 'dev')

  await mkdir(wranglerState, { recursive: true })
  await writeFile(join(wranglerState, 'sentinel'), '1')
  await mkdir(wranglerRuntime, { recursive: true })
  await writeFile(join(wranglerRuntime, 'sentinel'), '1')
  await mkdir(nextCache, { recursive: true })
  await writeFile(join(nextCache, 'sentinel'), '1')

  return {
    nextSentinel: join(nextCache, 'sentinel'),
    wranglerRuntimeSentinel: join(wranglerRuntime, 'sentinel'),
    wranglerStateSentinel: join(wranglerState, 'sentinel'),
  }
}

async function runFixtureInitializeWeb({ path, root }: { path: string; root: string }) {
  // Fixtures live under os.tmpdir(); pin process temp away from that prefix so
  // initialize still classifies this checkout as main (the suite subject).
  const isolatedTmp = await makeInitializeTempDir('voucha-dev-initialize-isolated-tmp-')
  await writeFile(
    join(path, 'pnpm'),
    `#!/bin/bash
/bin/mkdir -p "$PWD/node_modules/vouchington-tooling/scripts/worktree" "$PWD/node_modules/vouchington-tooling/bin"
/bin/cp -R "$WORKTREE_SCRIPTS_DIR/." "$PWD/node_modules/vouchington-tooling/scripts/worktree/"
/bin/cp "$PWD/host-storage-stub.mjs" "$PWD/node_modules/vouchington-tooling/bin/vouchington.mjs"
printf 'ran\\n' > "$PWD/pnpm-ran"
`,
  )
  await chmod(join(path, 'pnpm'), 0o755)

  const result = await runProcess('/bin/bash', [join(root, 'dev', 'initialize'), 'web'], {
    cwd: root,
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !key.startsWith('S3_BUCKET_')),
      ),
      S3_BUCKET_CRAWLS: 'shell-only',
      HOME: root,
      PATH: path,
      SKIP_NVM_INSTALL: '1',
      WORKTREE_SCRIPTS_DIR: join(devRoot, '../node_modules/vouchington-tooling/scripts/worktree'),
      TEMP: isolatedTmp,
      TMP: isolatedTmp,
      TMPDIR: isolatedTmp,
    },
  })

  return { ...result, stderr: result.stderr.trim(), stdout: result.stdout.trim() }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath)
    return true
  } catch {
    return false
  }
}

async function expectCacheSentinelsToExist(
  sentinels: Awaited<ReturnType<typeof writeCacheSentinels>>,
  exists: boolean,
) {
  expect(await fileExists(sentinels.wranglerStateSentinel)).toBe(exists)
  expect(await fileExists(sentinels.wranglerRuntimeSentinel)).toBe(exists)
  expect(await fileExists(sentinels.nextSentinel)).toBe(exists)
}

describe('initialize main web cache cleanup ordering', () => {
  it('reports every missing bucket before installing dependencies or writing env files', async () => {
    const root = await makeInitializeFixtureRepo()
    const bin = await makePathBin(['awk', 'basename', 'df', 'dirname', 'git', 'node'])
    await writeFile(join(root, 'voucha.env'), 'S3_BUCKET_IMAGES=images\nS3_BUCKET_IMAGE_UPLOADS=\n')

    const result = await runFixtureInitializeWeb({ path: bin, root })

    expect(result.code).toBe(1)
    expect(result.stderr).toContain('~/voucha.env')
    expect(result.stderr).toContain('Shell-only values do not persist')
    expect(result.stderr).not.toContain('S3_BUCKET_IMAGES')
    for (const suffix of [
      'IMAGE_UPLOADS',
      'SITEMAPS',
      'RENDERS',
      'ASSETS',
      'CRAWLS',
      'USER_EXPORTS',
      'QUARANTINE',
    ]) {
      expect(result.stderr).toContain(`S3_BUCKET_${suffix}`)
    }
    expect(await fileExists(join(root, 'pnpm-ran'))).toBe(false)
    expect(await fileExists(join(root, '.env'))).toBe(false)
  })

  it.each([
    { state: 'Docker is missing', docker: undefined, expected: 'Docker is not installed' },
    {
      state: 'the Docker daemon is unreachable',
      docker: '#!/bin/bash\n[ "$*" = info ] && exit 1\nexit 0\n',
      expected: 'Docker daemon is not reachable',
    },
  ])('preserves Wrangler and Next.js caches when $state', async ({ docker, expected }) => {
    const root = await makeInitializeFixtureRepo()
    const sentinels = await writeCacheSentinels(root)
    const bin = await makePathBin(['awk', 'basename', 'df', 'dirname', 'git', 'node'])
    if (docker) {
      await writeFile(join(bin, 'docker'), docker)
      await chmod(join(bin, 'docker'), 0o755)
    }

    const result = await runFixtureInitializeWeb({ path: bin, root })

    expect(result.code).toBe(1)
    expect(result.stdout).toContain(expected)
    await expectCacheSentinelsToExist(sentinels, true)
  })

  it('blocks before Docker and cache cleanup when host storage validation fails', async () => {
    const root = await makeInitializeFixtureRepo()
    const sentinels = await writeCacheSentinels(root)
    const dockerMarker = join(root, 'docker-was-called')
    const bin = await makePathBin(['awk', 'basename', 'df', 'dirname', 'git', 'node'])
    await writeFile(
      join(root, 'host-storage-stub.mjs'),
      `console.error('Error: synthetic host storage failure')
process.exitCode = 1
`,
    )
    await writeFile(
      join(bin, 'docker'),
      `#!/bin/bash
touch '${dockerMarker}'
exit 0
`,
    )
    await chmod(join(bin, 'docker'), 0o755)

    const result = await runFixtureInitializeWeb({ path: bin, root })

    expect(result.code).toBe(1)
    expect(result.stderr).toContain('synthetic host storage failure')
    expect(await fileExists(dockerMarker)).toBe(false)
    await expectCacheSentinelsToExist(sentinels, true)
  })

  it('rejects ambiguous database selectors before cache cleanup', async () => {
    const root = await makeInitializeFixtureRepo()
    const sentinels = await writeCacheSentinels(root)
    const dockerMutationMarker = join(root, 'docker-mutated')
    const pnpmMarker = join(root, 'pnpm-ran')
    const bin = await makePathBin(['awk', 'basename', 'df', 'dirname', 'git', 'node', 'tr'])
    await appendFile(join(root, 'voucha.env'), '\nexport PGHOST=dbhost\n')
    await writeFile(
      join(bin, 'docker'),
      `#!/bin/bash
if [ "$*" != info ]; then printf 'mutated\n' > '${dockerMutationMarker}'; fi
exit 0
`,
    )
    await chmod(join(bin, 'docker'), 0o755)

    const result = await runFixtureInitializeWeb({ path: bin, root })

    expect(result.code).toBe(1)
    expect(result.stderr).toContain('PGHOST cannot select the Vouchington worktree database')
    expect(result.stdout).not.toContain('Clearing stale dev caches')
    await expectCacheSentinelsToExist(sentinels, true)
    expect(await fileExists(dockerMutationMarker)).toBe(false)
    expect(await fileExists(pnpmMarker)).toBe(true)
    expect(await fileExists(join(root, '.env'))).toBe(false)
    expect(await fileExists(join(root, '.valkey-port'))).toBe(false)
  })

  it('clears Wrangler and Next.js caches after Docker prerequisites pass', async () => {
    const root = await makeInitializeFixtureRepo()
    const sentinels = await writeCacheSentinels(root)
    const bin = await makePathBin([
      'basename',
      'awk',
      'df',
      'dirname',
      'git',
      'grep',
      'head',
      'node',
      'rm',
      'tr',
    ])
    await writeFile(
      join(bin, 'docker'),
      `#!/bin/bash
case "$*" in
  info)
    exit 0
    ;;
  "ps -a --format {{.Names}}" | "ps -a --filter publish="*" --format {{.Names}}")
    exit 0
    ;;
  run\\ -d\\ --name*)
    exit 1
    ;;
  *)
    exit 1
    ;;
esac
`,
    )
    await chmod(join(bin, 'docker'), 0o755)

    const result = await runFixtureInitializeWeb({ path: bin, root })

    expect(result.code).not.toBe(0)
    expect(result.stdout).toContain('Clearing stale dev caches')
    await expectCacheSentinelsToExist(sentinels, false)
  })
})
