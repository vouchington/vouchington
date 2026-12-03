import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { assertWorkflowCommandDrift, getCiLocalTargets } from './ci-local.mts'
import type { CiLocalTarget } from './ci-local/types.mts'

describe('ci-local', () => {
  const execFileAsync = promisify(execFile)
  const scriptPath = fileURLToPath(new URL('ci-local.mts', import.meta.url))
  const testDirs: string[] = []

  afterEach(async () => {
    await Promise.all(testDirs.splice(0).map(dir => rm(dir, { force: true, recursive: true })))
  })

  async function makeWorkflowRepo(contents: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'voucha-ci-local-'))
    testDirs.push(dir)
    await mkdir(join(dir, '.github', 'workflows'), { recursive: true })
    await writeFile(join(dir, '.github', 'workflows', 'test.yml'), contents)
    return dir
  }

  describe('ci/ci-local.mts', () => {
    it('lists the supported local CI targets', async () => {
      const { stdout } = await execFileAsync('node', [scriptPath, '--list'])

      expect(stdout).toContain('static - ')
      expect(stdout).toContain('backend-smoke - ')
      expect(stdout).toContain('web-api - ')
      expect(stdout).toContain('web-integration - ')
      expect(stdout).toContain('postgres-schema - ')
    })

    it('prints inert help and rejects unknown flags, mixed help, and multiple targets', async () => {
      const help = await execFileAsync(process.execPath, [scriptPath, '--help'])
      expect(help.stdout).toContain('Usage:')

      for (const args of [['--wat'], ['--help', 'static'], ['static', 'backend-smoke']]) {
        await expect(execFileAsync(process.execPath, [scriptPath, ...args])).rejects.toMatchObject({
          code: 1,
        })
      }
    })

    it('rejects --dry-run without a target', async () => {
      await expect(
        execFileAsync(process.execPath, [scriptPath, '--dry-run']),
      ).rejects.toMatchObject({ code: 1 })
    })

    it('splits API database setup from full-stack web integration in dry-run mode', async () => {
      const api = await execFileAsync('node', [scriptPath, 'web-api', '--dry-run'])
      const { stdout } = await execFileAsync('node', [scriptPath, 'web-integration', '--dry-run'])

      expect(api.stdout).toContain('cd backend && node data-stores/psql/migrate.mts')
      expect(api.stdout).toContain('--project web-api')
      expect(api.stdout).not.toContain('setup-web-integration')
      expect(api.stdout).not.toContain('--project web-integration')
      expect(api.stdout).not.toContain('--coverage')
      expect(stdout).toContain('node ci/setup-web-integration.mts')
      expect(stdout).toContain('unset CF_WORKER_SECRET')
      expect(stdout).toContain('--project web-integration')
      expect(stdout).not.toContain('--project web-api')
      expect(stdout).not.toContain('--coverage')
    })

    it('prints backend-smoke local environment setup in dry-run mode', async () => {
      const { stdout } = await execFileAsync('node', [scriptPath, 'backend-smoke', '--dry-run'])

      expect(stdout).toContain('if [ -f .env ]; then source .env; fi')
      expect(stdout).toContain(
        'PORT=$(python3 node_modules/vouchington-tooling/scripts/allocate-browser-safe-ports.py 1)',
      )
      expect(stdout).not.toContain('NODE_V8_COVERAGE')
      expect(stdout).toContain('./scripts/tests/smoke-test-server.sh')
      expect(stdout).toContain('./scripts/tests/smoke-test-worker.sh')
    })

    it('fails drift detection when a registered workflow command is absent', async () => {
      const dir = await makeWorkflowRepo('name: test\n')
      const target: CiLocalTarget = {
        description: 'test',
        commands: [
          {
            command: 'echo local',
            description: 'local test',
            source: {
              workflow: '.github/workflows/test.yml',
              contains: 'echo remote',
            },
          },
        ],
      }

      expect(() => assertWorkflowCommandDrift({ static: target }, dir)).toThrow(
        'ci-local drift: local test command was not found',
      )
    })

    it('checks every expected workflow command when drift detection has multiple source lines', async () => {
      const dir = await makeWorkflowRepo('echo first\n')
      const target: CiLocalTarget = {
        description: 'test',
        commands: [
          {
            command: 'echo first && echo second',
            description: 'multi-line drift test',
            source: {
              workflow: '.github/workflows/test.yml',
              contains: ['echo first', 'echo second'],
            },
          },
        ],
      }

      expect(() => assertWorkflowCommandDrift({ static: target }, dir)).toThrow(
        'ci-local drift: multi-line drift test command was not found',
      )
    })

    it('keeps the registered dependency-license helper connected to the workflow after checkout', async () => {
      const repoRoot = fileURLToPath(new URL('..', import.meta.url))
      const command = getCiLocalTargets().static.commands.find(
        entry => entry.description === 'dependency license policy',
      )
      const source = command?.source
      expect(source).toBeDefined()
      if (!source) throw new Error('Missing dependency-license command source')
      expect(source.workflow).toMatch(/^\.github\/workflows\/[^/]+\.sh$/)
      const workflow = parseYaml(
        await readFile(join(repoRoot, '.github/workflows/static-code-analysis.yml'), 'utf8'),
      ) as {
        jobs: Record<
          string,
          {
            steps: Array<{
              name?: string
              run?: string
              uses?: string
              if?: string
              with?: Record<string, unknown>
            }>
          }
        >
      }
      const steps = workflow.jobs['static-code-analysis']!.steps
      const dependencyStep = steps.findIndex(step => step.name === 'Dependency license policy')
      const checkout = steps.findIndex(
        step =>
          step.uses?.startsWith('actions/checkout@') &&
          step.if === undefined &&
          step.with?.path === undefined &&
          step.with?.repository === undefined,
      )
      expect(checkout).toBeGreaterThanOrEqual(0)
      expect(dependencyStep).toBeGreaterThan(checkout)
      expect(steps[dependencyStep]?.run?.trim()).toBe(
        `source "$GITHUB_WORKSPACE/${source.workflow}"`,
      )
    })

    it('has no drift between the real ci-local targets and the real GitHub Actions workflow files', () => {
      const repoRoot = fileURLToPath(new URL('..', import.meta.url))

      expect(() => assertWorkflowCommandDrift(getCiLocalTargets(), repoRoot)).not.toThrow()
    })

    it('prints migration, contract, and test commands in dry-run mode', async () => {
      const { stdout } = await execFileAsync('node', [scriptPath, 'postgres-schema', '--dry-run'])

      expect(stdout).toContain('set -a; source .env; set +a')
      expect(stdout).toContain('export READ_DATABASE_URL="$DATABASE_URL"')
      expect(stdout).toContain('pnpm --dir backend run db:clean')
      expect(stdout).toContain(
        'cd backend && ENVIRONMENT=staging node data-stores/psql/migrate.mts',
      )
      expect(stdout).toContain(
        'migrate.mts) && NODE_ENV=test ENVIRONMENT=staging node ci/check-migrated-postgres-contracts.mts',
      )
      expect(stdout).toContain(
        'VITEST_MAX_WORKERS=1 pnpm exec ./ci/with-node-test-options vitest run --bail=3 --no-file-parallelism --project backend-postgres-schema',
      )
    })

    it('includes public static analysis commands', () => {
      const commands = getCiLocalTargets().static.commands.map(command => command.command)

      expect(commands).toContain('pnpm run no-mistakes')
      expect(commands).toContain('pnpm run selene')
      expect(commands).toContain('node ci/check-repository-policy-scans.mts')
      expect(commands).not.toContainEqual(expect.stringContaining('selene --config'))
      expect(commands).not.toContainEqual(expect.stringContaining('no-mistakes playwright check'))
    })

    it('prints the tracked Lua Selene script in the static dry run', async () => {
      const { stdout } = await execFileAsync('node', [scriptPath, 'static', '--dry-run'])

      expect(stdout).toContain('pnpm run selene')
      expect(stdout).not.toContain(
        'selene --config selene.toml backend/services/jwt-session/scripts',
      )
    })

    it('keeps command metadata available for all targets', () => {
      const targets = getCiLocalTargets()

      expect(Object.values(targets).every(target => target.commands.length > 0)).toBe(true)
      expect(
        targets['web-integration'].commands.some(command =>
          command.command.includes('unset CF_WORKER_SECRET'),
        ),
      ).toBe(true)
      expect(targets['web-api'].commands.some(command => command.command.includes('web-api'))).toBe(
        true,
      )
    })
  })
})
