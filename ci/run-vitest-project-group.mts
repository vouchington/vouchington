import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { matchesGlob, relative, resolve } from 'node:path'
import { backendBudgetTestFiles } from '../test-helpers/vitest-config/backend-data-projects.mts'
import { validateVitestCliTimeouts } from './vitest-cli-timeout-policy.mts'
import { backendCredentialedProjectNames } from '../test-helpers/vitest-config/backend-credentialed-project-info.mts'
import { toolingTestProjectNames } from '../test-helpers/vitest-config/tooling-project-registry.mts'

const dockerFreeBackendProjects = [
  'backend/data-stores/analytics',
  'backend/services/analytics',
  'backend-modules',
  'backend-no-data-mocks',
  'backend-script-units',
  'backend-test-helpers',
  'backend-email-templates',
] as const

const dockerBackedBackendProjects = [
  'backend/analytics-integration',
  'backend-data-stores',
  'backend-platform-stats-cache',
  'backend-mocks',
  'backend-real-glide-mq',
] as const

const backendCoreProjects = [
  'ts-shared',
  ...dockerFreeBackendProjects,
  ...dockerBackedBackendProjects,
] as const

// Each credentialed project gets its own group named after it (`backend-aws` -> ['backend-aws']),
// so a project added to the shared list is runnable as a group with no edit here.
const credentialedProjectGroups: Record<string, readonly string[]> = Object.fromEntries(
  backendCredentialedProjectNames.map(project => [project, [project]]),
)

export const VITEST_PROJECT_GROUPS = {
  backend: [...backendCoreProjects, ...backendCredentialedProjectNames],
  'backend-default': backendCoreProjects,
  'backend-analytics': [
    'backend/data-stores/analytics',
    'backend/services/analytics',
    'backend/analytics-integration',
  ],
  'backend-core': backendCoreProjects,
  'backend-modules': dockerFreeBackendProjects,
  'backend-docker': dockerBackedBackendProjects,
  ...credentialedProjectGroups,
  'backend-postgres-schema': ['backend-postgres-schema'],
  'email-templates': ['backend-email-templates'],
  'ts-shared': ['ts-shared'],
  tooling: toolingTestProjectNames,
  'web-api': ['web-api'],
  'web-integration': ['web-integration'],
  web: ['web'],
  'web-storybook': ['web-storybook'],
  lambdas: ['lambdas', 'lambdas-mocks', 'lambdas-portability'],
  'cloudflare-worker': [
    'cloudflare-worker',
    'cloudflare-worker-mocks',
    'cloudflare-worker-portability',
  ],
  portability: ['lambdas-portability', 'cloudflare-worker-portability'],
  'default-non-backend': [
    'web',
    'web-api',
    'web-integration',
    'lambdas',
    'lambdas-mocks',
    'lambdas-portability',
    'cloudflare-worker',
    'cloudflare-worker-mocks',
    'cloudflare-worker-portability',
  ],
} as const satisfies Record<string, readonly string[]>

const projectGroups: Readonly<Record<string, readonly string[] | undefined>> = VITEST_PROJECT_GROUPS

export function projectsForVitestGroup(group: string): readonly string[] {
  const projects = Object.hasOwn(projectGroups, group) ? projectGroups[group] : undefined
  if (projects === undefined) {
    throw new Error(`Unknown Vitest project group: ${group}`)
  }
  return projects
}

export function normalizeForwardedVitestArgs(args: readonly string[]): string[] {
  return args[0] === '--' ? args.slice(1) : [...args]
}

export function vitestProjectGroupCommand(
  group: string,
  forwardedArgs: readonly string[],
  env = process.env,
): { command: string; args: string[] } {
  const args = normalizeForwardedVitestArgs(forwardedArgs)
  validateVitestCliTimeouts(args)
  const projects = projectsForVitestGroup(group)
  const bunArgs = localBunGroupArgs(group, args, env)
  if (bunArgs) return { command: 'bun', args: bunArgs }
  return {
    command: './ci/with-node-test-options',
    args: ['vitest', 'run', ...projects.flatMap(project => ['--project', project]), ...args],
  }
}

// Only exact file paths can replace Vitest substring filtering safely. Preserve
// Vitest-only options and callers that request a single combined reporter output.
function localBunGroupArgs(
  group: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): string[] | undefined {
  if (group === 'web-storybook' || env.VITEST_JUNIT_OUTPUT_FILE || env.VITEST_TIMINGS_REPORT_FILE)
    return
  const files: string[] = []
  let coverage = env.VITEST_COVERAGE_ENABLED === 'true'
  for (const arg of args) {
    if (arg === '--coverage' || arg === '--coverage=true') {
      coverage = true
    } else {
      if (arg.startsWith('-') || !statSync(arg, { throwIfNoEntry: false })?.isFile()) return
      files.push(relative(process.cwd(), resolve(arg)))
    }
  }
  // Only the full budget batch supports coverage.
  if (
    coverage &&
    files.some(file => backendBudgetTestFiles.some(pattern => matchesGlob(file, pattern)))
  )
    return
  return [
    '--no-env-file',
    'ci/bun-project-group.mts',
    group,
    ...(coverage ? ['--coverage'] : []),
    ...files,
  ]
}

interface RunDependencies {
  env?: NodeJS.ProcessEnv
  spawn?: typeof spawn
}

export async function runVitestProjectGroup(
  group: string,
  forwardedArgs: readonly string[],
  dependencies: RunDependencies = {},
): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  const inheritedEnv = dependencies.env ?? process.env
  const { command, args } = vitestProjectGroupCommand(group, forwardedArgs, inheritedEnv)
  const child = (dependencies.spawn ?? spawn)(command, args, {
    env: inheritedEnv,
    stdio: 'inherit',
  })

  return new Promise((resolveResult, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => resolveResult({ code, signal }))
  })
}

interface ChildCompletionDependencies {
  kill?: (pid: number, signal: NodeJS.Signals) => boolean
  pid?: number
  setExitCode?: (code: number) => void
}

export function propagateVitestChildCompletion(
  result: { code: number | null; signal: NodeJS.Signals | null },
  dependencies: ChildCompletionDependencies = {},
): void {
  if (result.signal !== null) {
    // eslint-disable-next-line no-restricted-properties -- preserve the child signal at this process boundary
    ;(dependencies.kill ?? process.kill)(dependencies.pid ?? process.pid, result.signal)
    return
  }
  ;(dependencies.setExitCode ?? (code => (process.exitCode = code)))(result.code ?? 1)
}

async function main(): Promise<void> {
  const [group, ...forwardedArgs] = process.argv.slice(2)
  if (group === undefined) {
    throw new Error(
      'Usage: bun --no-env-file ci/run-vitest-project-group.mts <group> [--] [vitest args...]',
    )
  }
  const result = await runVitestProjectGroup(group, forwardedArgs)
  propagateVitestChildCompletion(result)
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
}
