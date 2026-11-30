import { execFileSync, spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { field, type HerdrRun } from './herdr-client.mts'

export type DeferredClose = {
  waitPid: number
  closeArgs: string[]
  root: string
  stateFile: string
  expectedState: string
  lockDir: string
}

export function psParentOf(pid: number): number | undefined {
  try {
    const out = execFileSync('ps', ['-p', String(pid), '-o', 'ppid='], { encoding: 'utf8' })
    const parent = Number.parseInt(out.trim(), 10)
    return Number.isInteger(parent) && parent > 0 ? parent : undefined
  } catch {
    return undefined
  }
}

/**
 * The top-level command the caller's pane shell started: the ancestor of `pid` whose parent is
 * the shell. dev/reset and dev/teardown keep working after stop-services, so this command, not
 * stop-services, is what must exit before the caller's tab closes.
 */
export function findCallerCommand(
  herdr: HerdrRun,
  paneId: string,
  pid: number,
  parentOf: (pid: number) => number | undefined,
): number | undefined {
  const shellPid = field(
    herdr(['pane', 'process-info', '--pane', paneId]),
    'process_info',
    'shell_pid',
  )
  if (typeof shellPid !== 'number') return undefined
  let current = pid
  for (let depth = 0; depth < 64 && current !== shellPid; depth++) {
    const parent = parentOf(current)
    if (parent === undefined) return undefined
    if (parent === shellPid) return current
    current = parent
  }
  return undefined
}

/** Detached watcher that outlives this process and the pane's command. */
export function spawnDeferredClose(herdrBin: string, options: DeferredClose): void {
  spawn(
    process.execPath,
    [
      resolve(import.meta.dirname, 'deferred-herdr-close.mts'),
      String(options.waitPid),
      options.root,
      options.stateFile,
      options.lockDir,
      options.expectedState,
      herdrBin,
      ...options.closeArgs,
    ],
    { detached: true, stdio: 'ignore' },
  ).unref()
}
