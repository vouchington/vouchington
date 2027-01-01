#!/usr/bin/env node

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { toolingWorkflowProjectNames } from '../test-helpers/vitest-config/tooling-project-registry.mts'
import { formatDeadlineReport } from './backend-unit-unfinished-files.mts'
import {
  propagateVitestChildCompletion,
  vitestProjectGroupCommand,
} from './run-vitest-project-group.mts'
import { runForkLeakPreflight } from './vitest-fork-leak-preflight.mts'
import {
  startToolingHangWatchdog,
  type ToolingHangWatchdogDeps,
} from './tooling-test-hang-watchdog.mts'

export { toolingWorkflowProjectNames }

export type ToolingTestExecutor = (
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
) => ToolingTestResult

export type ToolingTestResult = {
  code: number | null
  signal: NodeJS.Signals | null
}

export type ToolingWatchedRunDeps = Pick<
  ToolingHangWatchdogDeps,
  'clearInterval' | 'killProcessGroup' | 'now' | 'reportUnfinished' | 'setInterval' | 'stderr'
> & {
  offParentSignal: (signal: NodeJS.Signals, listener: () => void) => void
  onParentSignal: (signal: NodeJS.Signals, listener: () => void) => void
  spawn: typeof spawn
  stdout: Pick<NodeJS.WriteStream, 'write'>
}

export function buildToolingTestArgs(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const forwardedArgs = args[0] === '--' ? args.slice(1) : args
  if (forwardedArgs.some(arg => arg === '--project' || arg.startsWith('--project='))) {
    throw new Error('test:tooling owns project selection through the central registry')
  }
  if (forwardedArgs.includes('--workflow-projects')) {
    // run.mts takes one project. Never let a second project become a file filter.
    const [project] = toolingWorkflowProjectNames
    if (!project || toolingWorkflowProjectNames.length !== 1) {
      throw new Error('The watched Bun step needs exactly one tooling project')
    }
    const bunArgs = ['bun', '--no-env-file', 'test-helpers/bun-test/run.mts', project]
    for (const arg of forwardedArgs) {
      if (arg !== '--workflow-projects')
        bunArgs.push(arg === '--coverage=true' ? '--coverage' : arg)
    }
    return bunArgs
  }

  const local = vitestProjectGroupCommand('tooling', args, env)
  return local.command === 'bun' ? ['bun', ...local.args] : local.args
}

/** Names the files the progress reporter saw start but not finish, plus the largest processes. */
export function reportToolingUnfinished(
  progressFile: string | undefined,
  topProcesses: () => string = () =>
    (
      spawnSync('ps', ['-eo', 'pid,rss,pmem,etime,args', '--sort=-rss'], { encoding: 'utf8' })
        .stdout ?? ''
    )
      .split('\n')
      .slice(0, 15)
      .join('\n'),
): string {
  let progress: string
  try {
    progress = progressFile ? readFileSync(progressFile, 'utf8') : ''
  } catch {
    return '[tooling-deadline] no file progress was recorded\n'
  }
  const processes = topProcesses()
    .split('\n')
    .filter(Boolean)
    .map(line => `[tooling-deadline] ps ${line}\n`)
    .join('')
  return `${formatDeadlineReport(progress, 'tooling-deadline')}${processes}`
}

function killProcessGroup(pid: number, signal: NodeJS.Signals): void {
  // eslint-disable-next-line no-restricted-properties -- process-group SIGKILL is the hang watchdog
  process.kill(-pid, signal)
}

const executeToolingTests: ToolingTestExecutor = (command, args, env) => {
  const result = spawnSync(command, args, { env, stdio: 'inherit' })
  if (result.error) throw result.error
  return { code: result.status, signal: result.signal }
}

export function toolingCoverageEnabled(args: readonly string[], env: NodeJS.ProcessEnv): boolean {
  return (
    args.some(argument => argument === '--coverage' || argument === '--coverage=true') ||
    env.VITEST_COVERAGE_ENABLED === 'true'
  )
}

export function toolingTestCommand(
  args: string[],
  baseEnv: NodeJS.ProcessEnv = process.env,
): { command: string; args: string[]; env: NodeJS.ProcessEnv } {
  return {
    command: process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    args: ['exec', './ci/with-node-test-options', ...buildToolingTestArgs(args, baseEnv)],
    env: {
      ...baseEnv,
      VITEST_COVERAGE_SCOPE: 'tooling',
    },
  }
}

export function runToolingTests(
  args: string[],
  execute: ToolingTestExecutor = executeToolingTests,
  baseEnv: NodeJS.ProcessEnv = process.env,
): ToolingTestResult {
  const invocation = toolingTestCommand(args, baseEnv)
  return execute(invocation.command, invocation.args, invocation.env)
}

function tee(stream: NodeJS.ReadableStream | null, write: (chunk: string) => boolean): void {
  stream?.on('data', chunk => {
    write(String(chunk))
  })
}

export async function runToolingTestsWatched(
  args: string[],
  baseEnv: NodeJS.ProcessEnv = process.env,
  deps: ToolingWatchedRunDeps = {
    spawn,
    now: () => Date.now(),
    setInterval: (callback, ms) => setInterval(callback, ms),
    clearInterval: handle => clearInterval(handle as NodeJS.Timeout),
    killProcessGroup,
    reportUnfinished: () => reportToolingUnfinished(baseEnv.VITEST_FILE_PROGRESS_FILE),
    onParentSignal: (signal, listener) => process.on(signal, listener),
    offParentSignal: (signal, listener) => process.off(signal, listener),
    stderr: process.stderr,
    stdout: process.stdout,
  },
): Promise<ToolingTestResult> {
  const invocation = toolingTestCommand(args, baseEnv)
  const child: ChildProcess = deps.spawn(invocation.command, invocation.args, {
    env: invocation.env,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const pid = child.pid
  if (pid === undefined) throw new Error('tooling test spawn produced no pid')
  const watchdog = startToolingHangWatchdog(pid, deps, {
    projectGroup: invocation.args.includes('ci/bun-project-group.mts'),
    coverageEnabled: toolingCoverageEnabled(invocation.args, invocation.env),
    wallClock: invocation.env.CI === 'true' || invocation.env.GITHUB_ACTIONS === 'true',
  })
  const onStop = () => deps.killProcessGroup(pid, 'SIGTERM')
  deps.onParentSignal('SIGINT', onStop)
  deps.onParentSignal('SIGTERM', onStop)
  tee(child.stdout, chunk => {
    watchdog.onOutput(chunk, 'stdout')
    return deps.stdout.write(chunk)
  })
  tee(child.stderr, chunk => {
    watchdog.onOutput(chunk, 'stderr')
    return deps.stderr.write(chunk)
  })
  try {
    return await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => resolve({ code, signal }))
    })
  } finally {
    deps.offParentSignal('SIGINT', onStop)
    deps.offParentSignal('SIGTERM', onStop)
    watchdog.stop()
  }
}

if (import.meta.main) {
  runForkLeakPreflight()
    .then(() => runToolingTestsWatched(process.argv.slice(2)))
    .then(propagateVitestChildCompletion)
    .catch((err: unknown) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
      process.exitCode = 1
    })
}
