import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ACTIVE_HOOK_NAMES = [
  'commit-msg',
  'post-checkout',
  'post-merge',
  'post-rewrite',
  'pre-push',
] as const

describe('husky-hooks', () => {
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  const huskyDir = `${repoRoot}/.husky`
  const githubActionsGuard = '[ "${GITHUB_ACTIONS:-}" = "true" ] && exit 0\n'

  function hookPath(name: string): string {
    return `${huskyDir}/${name}`
  }

  it('keeps every active hook as a no-op in GitHub Actions', () => {
    for (const hook of ACTIVE_HOOK_NAMES) {
      const expectedPrefix = `#!/bin/sh\n${githubActionsGuard}`
      expect(readFileSync(hookPath(hook), 'utf8').slice(0, expectedPrefix.length)).toBe(
        expectedPrefix,
      )
    }
  })

  it('validates commit messages and prints the cheap before-push commands', () => {
    expect(readFileSync(hookPath('commit-msg'), 'utf8')).toBe(`#!/bin/sh
${githubActionsGuard}set -e

pnpm exec commitlint --edit "$1"

cat <<'EOF'

Before pushing, run only these cheap commands. GitHub Actions is the full gate.
  pnpm exec oxlint --deny-warnings --type-aware <changed TS/MTS files and their direct dependents>
  pnpm exec vitest run <directly changed test files> --bail=3
  git diff --name-only origin/main...HEAD
  pnpm exec oxfmt --check <changed supported files>
EOF
`)
    expect(statSync(hookPath('commit-msg')).mode & 0o111).not.toBe(0)
  })

  it('preserves the commitlint failure status', () => {
    const tmp = mkdtempSync(`${tmpdir()}/voucha-husky-`)

    try {
      const bin = `${tmp}/bin`
      mkdirSync(bin)
      writeFileSync(`${bin}/pnpm`, '#!/bin/sh\nexit 17\n')
      chmodSync(`${bin}/pnpm`, 0o755)
      const developerEnv = { ...process.env }
      delete developerEnv.GITHUB_ACTIONS

      const result = spawnSync('sh', ['-e', hookPath('commit-msg'), `${tmp}/COMMIT_EDITMSG`], {
        encoding: 'utf8',
        env: {
          ...developerEnv,
          PATH: `${bin}:${process.env.PATH ?? ''}`,
        },
      })

      expect(result.status).toBe(17)
      expect(result.stdout).not.toContain('Before pushing, run only these cheap commands')
    } finally {
      rmSync(tmp, { force: true, recursive: true })
    }
  })

  function runPrePush(nodeStatus: number, pnpmStatus: number) {
    const bin = mkdtempSync(`${tmpdir()}/voucha-husky-`)

    try {
      for (const [name, status] of Object.entries({ node: nodeStatus, pnpm: pnpmStatus })) {
        writeFileSync(`${bin}/${name}`, `#!/bin/sh\nexit ${status}\n`, { mode: 0o755 })
      }
      const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }
      delete env.GITHUB_ACTIONS

      return spawnSync('sh', ['-e', hookPath('pre-push')], { encoding: 'utf8', env })
    } finally {
      rmSync(bin, { force: true, recursive: true })
    }
  }

  it('blocks a push when changed-file lint fails', () => {
    expect(runPrePush(1, 0).status).toBe(1)
  })

  it('allows a push when the changed-file runner exits with status 2', () => {
    expect(runPrePush(2, 0).status).toBe(0)
  })

  it('allows a push and warns on stderr when local catalog checks fail', () => {
    const result = runPrePush(0, 1)

    expect(result.status).toBe(0)
    expect(result.stderr).toContain('Advisory: local catalog checks did not pass.')
  })

  it('does not invoke hook payloads in GitHub Actions', () => {
    const tmp = mkdtempSync(`${tmpdir()}/voucha-husky-`)

    try {
      const bin = `${tmp}/bin`
      const executableLog = `${tmp}/executables.log`
      mkdirSync(bin)
      for (const executable of ['git', 'pnpm']) {
        writeFileSync(
          `${bin}/${executable}`,
          `#!/bin/sh\nprintf '%s\\n' ${JSON.stringify(executable)} >> ${JSON.stringify(executableLog)}\n`,
        )
        chmodSync(`${bin}/${executable}`, 0o755)
      }

      const hookArgs: Record<string, string[]> = {
        'commit-msg': [`${tmp}/COMMIT_EDITMSG`],
        'post-checkout': ['old', 'new', '1'],
        'post-merge': ['0'],
        'post-rewrite': ['rebase'],
        'pre-push': [],
      }

      for (const [hook, args] of Object.entries(hookArgs)) {
        const result = spawnSync('sh', ['-e', hookPath(hook), ...args], {
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_ACTIONS: 'true',
            PATH: `${bin}:${process.env.PATH ?? ''}`,
          },
        })

        expect(result.status).toBe(0)
        expect(result.stdout).toBe('')
        expect(result.stderr).toBe('')
      }

      expect(existsSync(executableLog)).toBe(false)
    } finally {
      rmSync(tmp, { force: true, recursive: true })
    }
  })

  it('post-merge leaves worktree cleanup to explicit maintenance', () => {
    const tmp = mkdtempSync(`${tmpdir()}/voucha-husky-`)

    try {
      spawnSync('git', ['init', '-q'], { cwd: tmp })
      mkdirSync(`${tmp}/dev`)
      const argsFile = `${tmp}/cleanup-args`
      writeFileSync(
        `${tmp}/dev/cleanup`,
        `#!/bin/sh\nprintf '%s\\n' "$*" > ${JSON.stringify(argsFile)}\n`,
      )
      chmodSync(`${tmp}/dev/cleanup`, 0o755)

      const result = spawnSync('sh', ['-e', hookPath('post-merge'), '0'], {
        cwd: tmp,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_ACTIONS: '' },
      })

      expect(result.status).toBe(0)
      expect(existsSync(argsFile)).toBe(false)
      expect(readFileSync(hookPath('post-merge'), 'utf8')).not.toContain('worktree reclaim')
    } finally {
      rmSync(tmp, { force: true, recursive: true })
    }
  })

  it('keeps dependency-refresh hooks scoped to manifest changes', () => {
    const postRewrite = readFileSync(hookPath('post-rewrite'), 'utf8')
    const postMerge = readFileSync(hookPath('post-merge'), 'utf8')
    const postCheckout = readFileSync(hookPath('post-checkout'), 'utf8')

    expect(postRewrite).toContain('[ "$1" = "rebase" ] || exit 0')
    expect(postRewrite).toContain('git diff --name-only ORIG_HEAD HEAD')
    expect(postMerge).toContain('git diff --name-only ORIG_HEAD HEAD')
    expect(postCheckout).toContain('[ "$3" = "1" ] || exit 0')
    expect(postCheckout).toContain('0'.repeat(40))
    expect(postCheckout).toContain('git diff --name-only "$1" "$2" 2>/dev/null')
    expect(postRewrite).toContain('pnpm-lock\\.yaml|package\\.json|pnpm-workspace\\.yaml')
    expect(postMerge).toContain('pnpm-lock\\.yaml|package\\.json|pnpm-workspace\\.yaml')
    expect(postCheckout).toContain('pnpm-lock\\.yaml|package\\.json|pnpm-workspace\\.yaml')
    expect(postRewrite).toContain('if pnpm install; then')
    expect(postMerge).toContain('if pnpm install; then')
    expect(postCheckout).toContain('if pnpm install; then')
    expect(statSync(hookPath('post-checkout')).mode & 0o111).not.toBe(0)
  })
})
