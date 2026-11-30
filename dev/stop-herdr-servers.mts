import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createHerdrRun,
  HerdrError,
  tabLabel,
  workspaceExists,
  field,
  type HerdrRun,
} from './herdr-client.mts'
import { readState, servers, stateFile } from './herdr-servers.mts'
import { launchLockDir } from './launch-lock.mts'

export type StopOptions = {
  herdr: HerdrRun
  root: string
  /** HERDR_WORKSPACE_ID, HERDR_TAB_ID and HERDR_PANE_ID of the caller's own pane. */
  caller: { workspaceId?: string; tabId?: string; paneId?: string }
  log: (line: string) => void
  /** Pid of the process running stopServers. */
  pid?: number
  /** Parent pid of a process, or undefined when it is gone or unknown. */
  parentOf?: (pid: number) => number | undefined
  /**
   * Closes the caller's tab or workspace after `waitPid` exits, then removes `stateFile`, but only
   * while `stateFile` still holds `expectedState`, under the launch lock `lockDir`.
   */
  deferClose?: (options: DeferredClose) => void
}

export type DeferredClose = {
  waitPid: number
  closeArgs: string[]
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
      options.stateFile,
      options.lockDir,
      options.expectedState,
      herdrBin,
      ...options.closeArgs,
    ],
    { detached: true, stdio: 'ignore' },
  ).unref()
}

/** Closes exactly the tabs (or the workspace) the launcher recorded, then forgets them. */
export function stopServers({
  herdr,
  root,
  caller,
  log,
  pid = process.pid,
  parentOf = psParentOf,
  deferClose,
}: StopOptions): void {
  const state = readState(root)
  // The deferred close only acts while the state file still holds exactly what was scheduled against.
  const expectedState = state ? readFileSync(stateFile(root), 'utf8') : ''
  if (!state) {
    log('No herdr dev servers recorded for this worktree')
    return
  }
  const closers: { inCaller: boolean; closeArgs: string[]; close: () => void }[] = []
  if (state.createdWorkspace) {
    if (workspaceExists(herdr, state.workspaceId)) {
      closers.push({
        inCaller: caller.workspaceId === state.workspaceId,
        closeArgs: ['workspace', 'close', state.workspaceId],
        close: () => {
          log(`Closing workspace ${state.workspaceId}`)
          herdr(['workspace', 'close', state.workspaceId])
        },
      })
    } else {
      log(`Workspace ${state.workspaceId} is already closed`)
    }
  } else {
    for (const name of servers) {
      const tabId = state.tabs[name]
      if (tabId === undefined) continue
      const label = tabLabel(herdr, tabId)
      if (label !== name) {
        log(
          label === undefined
            ? `Tab ${name} is already closed`
            : `Leaving tab ${tabId}: its label is now "${label}", not "${name}"`,
        )
        continue
      }
      closers.push({
        inCaller: caller.tabId === tabId,
        closeArgs: ['tab', 'close', tabId],
        close: () => {
          log(`Closing tab ${name}`)
          herdr(['tab', 'close', tabId])
        },
      })
    }
  }
  for (const closer of closers) if (!closer.inCaller) closer.close()
  const callerCloser = closers.find(closer => closer.inCaller)
  if (!callerCloser) {
    rmSync(stateFile(root), { force: true })
    return
  }
  // Closing the caller's own tab or workspace would kill the command that called us (reset and
  // teardown still have work to do), so close it once that command exits. The state file stays
  // until the close succeeds so a failed or deferred close can be retried.
  const commandPid =
    caller.paneId !== undefined && deferClose !== undefined
      ? findCallerCommand(herdr, caller.paneId, pid, parentOf)
      : undefined
  if (commandPid === undefined || !deferClose) {
    log('Could not identify the caller command; leaving the tab or workspace holding it open')
    return
  }
  deferClose({
    waitPid: commandPid,
    closeArgs: callerCloser.closeArgs,
    stateFile: stateFile(root),
    expectedState,
    lockDir: launchLockDir(root),
  })
  log('The tab or workspace holding this command will close when it finishes')
}

// Called by dev/stop-services when this worktree has recorded herdr tabs.
if (import.meta.main) {
  try {
    const herdrBin = process.env.HERDR_BIN || 'herdr'
    stopServers({
      herdr: createHerdrRun(herdrBin),
      root: resolve(import.meta.dirname, '..'),
      caller: {
        workspaceId: process.env.HERDR_WORKSPACE_ID,
        tabId: process.env.HERDR_TAB_ID,
        paneId: process.env.HERDR_PANE_ID,
      },
      deferClose: options => spawnDeferredClose(herdrBin, options),
      log: line => console.log(`  ${line}`),
    })
  } catch (err) {
    console.error(err instanceof HerdrError ? `herdr: ${err.message}` : String(err))
    process.exitCode = 1
  }
}
