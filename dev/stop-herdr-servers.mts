import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createHerdrRun,
  HerdrError,
  tabLabel,
  workspaceExists,
  type HerdrRun,
} from './herdr-client.mts'
import { readState, servers, stateFile } from './herdr-servers.mts'

export type StopOptions = {
  herdr: HerdrRun
  root: string
  /** HERDR_WORKSPACE_ID and HERDR_TAB_ID of the caller's own pane. */
  caller: { workspaceId?: string; tabId?: string }
  log: (line: string) => void
}

/** Closes exactly the tabs (or the workspace) the launcher recorded, then forgets them. */
export function stopServers({ herdr, root, caller, log }: StopOptions): void {
  const state = readState(root)
  if (!state) {
    log('No herdr dev servers recorded for this worktree')
    return
  }
  const closers: { inCaller: boolean; close: () => void }[] = []
  if (state.createdWorkspace) {
    if (workspaceExists(herdr, state.workspaceId)) {
      closers.push({
        inCaller: caller.workspaceId === state.workspaceId,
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
        close: () => {
          log(`Closing tab ${name}`)
          herdr(['tab', 'close', tabId])
        },
      })
    }
  }
  for (const closer of closers) if (!closer.inCaller) closer.close()
  rmSync(stateFile(root), { force: true })
  // Closing the caller's own tab or workspace ends this process, so it comes last.
  for (const closer of closers) if (closer.inCaller) closer.close()
}

// Called by dev/stop-services when this worktree has recorded herdr tabs.
if (import.meta.main) {
  try {
    stopServers({
      herdr: createHerdrRun(process.env.HERDR_BIN || 'herdr'),
      root: resolve(import.meta.dirname, '..'),
      caller: { workspaceId: process.env.HERDR_WORKSPACE_ID, tabId: process.env.HERDR_TAB_ID },
      log: line => console.log(`  ${line}`),
    })
  } catch (err) {
    console.error(err instanceof HerdrError ? `herdr: ${err.message}` : String(err))
    process.exitCode = 1
  }
}
