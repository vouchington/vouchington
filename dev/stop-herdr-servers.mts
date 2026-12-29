import { readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  findCallerCommand,
  psParentOf,
  spawnDeferredClose,
  type DeferredClose,
} from './caller-command.mts'
import {
  createHerdrRun,
  HerdrError,
  tabLabel,
  workspaceExists,
  type HerdrRun,
} from './herdr-client.mts'
import { readState, servers, stateFile } from './herdr-servers.mts'
import { acquireLock, launchLockDir, LaunchLockHeldError } from './launch-lock.mts'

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

/** Closes exactly the tabs (or the workspace) the launcher recorded, then forgets them. */
export function stopServers(options: StopOptions): void {
  const { herdr, root, caller, log, pid = process.pid, parentOf = psParentOf, deferClose } = options
  // The lock keeps a concurrent ./dev/servers from losing its new record to the state removal.
  let release: () => void
  try {
    release = acquireLock(root)
  } catch (err) {
    if (err instanceof LaunchLockHeldError) {
      throw new Error(
        'Another ./dev/servers is running for this worktree; retry the stop once it finishes',
        {
          cause: err,
        },
      )
    }
    throw err
  }
  let deferred: { closeArgs: string[]; expectedState: string } | undefined
  try {
    deferred = closeRecorded({ herdr, root, caller, log })
  } finally {
    release()
  }
  if (!deferred) return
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
    closeArgs: deferred.closeArgs,
    root,
    stateFile: stateFile(root),
    expectedState: deferred.expectedState,
    lockDir: launchLockDir(root),
  })
  log('The tab or workspace holding this command will close when it finishes')
}

/** Under the launch lock: closes the recorded tabs outside the caller and returns the caller's close. */
function closeRecorded({
  herdr,
  root,
  caller,
  log,
}: Pick<StopOptions, 'herdr' | 'root' | 'caller' | 'log'>):
  | { closeArgs: string[]; expectedState: string }
  | undefined {
  const state = readState(root)
  if (!state) {
    log('No herdr dev servers recorded for this worktree')
    return undefined
  }
  // The deferred close only acts while the state file still holds exactly what was scheduled against.
  const expectedState = readFileSync(stateFile(root), 'utf8')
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
    for (const name of [...servers, 'aws-emulator']) {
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
    return undefined
  }
  return { closeArgs: callerCloser.closeArgs, expectedState }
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
