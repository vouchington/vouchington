import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it, onTestFinished } from 'vitest'

const execFileAsync = promisify(execFile)

async function runRebase(args: string[], env: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'voucha-rebase-onto-main-'))
  onTestFinished(() => rm(root, { force: true, recursive: true }))
  const bin = await mkdtemp(join(tmpdir(), 'voucha-rebase-onto-main-bin-'))
  onTestFinished(() => rm(bin, { force: true, recursive: true }))
  await writeFile(
    join(bin, 'git'),
    `#!/usr/bin/env bash
log="\${FAKE_COMMAND_LOG:?}"
if [ "$1" = "-C" ]; then shift 2; fi
printf 'git %s\\n' "$*" >> "$log"
if [ "$1" = "merge-base" ]; then [ -n "\${FAKE_IS_ANCESTOR:-}" ]; fi
`,
  )
  await writeFile(
    join(bin, 'gh'),
    `#!/usr/bin/env bash
log="\${FAKE_COMMAND_LOG:?}"
printf 'gh %s\\n' "$*" >> "$log"
if [ "$*" = "stack view --json" ]; then
  [ -n "\${FAKE_STACK_JSON:-}" ] || exit 2
  printf '%s' "$FAKE_STACK_JSON"
fi
if [ "$1 $2" = "pr view" ]; then printf 'lower-head\\n'; fi
`,
  )
  await chmod(join(bin, 'git'), 0o755)
  await chmod(join(bin, 'gh'), 0o755)
  const dev = join(root, 'dev')
  await mkdir(dev, { recursive: true })
  const repoDev = join(import.meta.dirname, '..')
  await writeFile(join(dev, 'rebase-onto-main'), await readFile(join(repoDev, 'rebase-onto-main')))
  await chmod(join(dev, 'rebase-onto-main'), 0o755)
  const logPath = join(root, 'commands.log')
  // The script parses JSON with `node -e`: put Node's own directory on PATH, whichever runtime
  // runs this test.
  const { stdout: nodePath } = await execFileAsync('node', ['-p', 'process.execPath'])
  try {
    const result = await execFileAsync('bash', [join(dev, 'rebase-onto-main'), ...args], {
      cwd: root,
      env: {
        ...process.env,
        CURSOR_SANDBOX: '',
        SANDBOX_RUNTIME: '',
        ...env,
        FAKE_COMMAND_LOG: logPath,
        PATH: `${bin}:${dirname(nodePath.trim())}:/usr/bin:/bin`,
      },
    })
    return { exitCode: 0, log: await readFile(logPath, 'utf8'), stderr: result.stderr }
  } catch (err: unknown) {
    const failed = err as { code?: number; stderr?: string }
    return {
      exitCode: failed.code ?? 1,
      log: await readFile(logPath, 'utf8').catch(() => ''),
      stderr: failed.stderr ?? '',
    }
  }
}

describe('rebase-onto-main', () => {
  it('fetches and rebases when a sandbox marker is set', async () => {
    const result = await runRebase([], { SANDBOX_RUNTIME: '1', CURSOR_SANDBOX: 'seatbelt' })
    expect(result.exitCode).toBe(0)
    expect(result.log).toContain('git fetch origin main')
    expect(result.log).toContain('git rebase origin/main')
  })

  it('runs gh stack rebase when a sandbox marker is set', async () => {
    const result = await runRebase(['--stack'], { SANDBOX_RUNTIME: '1' })
    expect(result.exitCode).toBe(0)
    expect(result.log).toContain('git fetch origin main')
    expect(result.log).toContain('gh stack rebase')
    expect(result.log).not.toContain('git rebase origin/main')
  })

  it('keeps gh stack rebase while several layers are open', async () => {
    const result = await runRebase(['--stack', '--upstack'], {
      FAKE_STACK_JSON: stackJson([false, false]),
    })
    expect(result.exitCode).toBe(0)
    expect(result.log).toContain('gh stack rebase --upstack')
    expect(result.log).not.toContain('git rebase origin/main')
  })

  it('replays only the commits above a squash-merged lower layer', async () => {
    const result = await runRebase(['--stack'], {
      FAKE_IS_ANCESTOR: '1',
      FAKE_STACK_JSON: stackJson([true, false]),
    })
    expect(result.exitCode).toBe(0)
    expect(result.log).toContain('gh pr view 100 --json headRefOid --jq .headRefOid')
    expect(result.log).toContain('git rebase --onto origin/main lower-head')
    expect(result.log).not.toContain('gh stack rebase')
    expect(result.stderr).toContain('Only one open stack layer remains')
  })

  it('rebases onto origin/main when the merged head is not in the branch', async () => {
    const result = await runRebase(['--stack'], { FAKE_STACK_JSON: stackJson([true, false]) })
    expect(result.exitCode).toBe(0)
    expect(result.log).toContain('git rebase origin/main')
    expect(result.log).not.toContain('--onto')
  })

  it('keeps gh stack rebase when run from a merged lower layer', async () => {
    const result = await runRebase(['--stack', '--upstack'], {
      FAKE_STACK_JSON: stackJson([true, false], 0),
    })
    expect(result.exitCode).toBe(0)
    expect(result.log).toContain('gh stack rebase --upstack')
    expect(result.log).not.toContain('git rebase')
  })

  it('rebases a lone open layer onto origin/main', async () => {
    const result = await runRebase(['--stack'], { FAKE_STACK_JSON: stackJson([false]) })
    expect(result.exitCode).toBe(0)
    expect(result.log).not.toContain('gh pr view')
    expect(result.log).toContain('git rebase origin/main')
  })
})

function stackJson(merged: boolean[], current = merged.length - 1) {
  return JSON.stringify({
    branches: merged.map((isMerged, index) => ({
      isCurrent: index === current,
      isMerged,
      name: `layer-${index}`,
      pr: { number: 100 + index, state: isMerged ? 'MERGED' : 'OPEN' },
    })),
  })
}
