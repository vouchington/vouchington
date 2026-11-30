import { mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  field,
  isRecord,
  paneIsDead,
  parseJson,
  requireString,
  tabLabel,
  workspaceExists,
  type HerdrRun,
} from './herdr-client.mts'

// Runs the local dev servers as one herdr tab each, inside the herdr workspace of this worktree.
// Design: docs/development/local-development/reference-starting-services.md

export const servers = ['nextjs', 'backend', 'worker', 'cloudflare', 'lambdas'] as const

export type DevServersState = {
  workspaceId: string
  createdWorkspace: boolean
  tabs: Record<string, string>
  panes: Record<string, string>
}

export function stateFile(root: string): string {
  return join(root, '.local/dev-servers/herdr.json')
}

export function readState(root: string): DevServersState | undefined {
  let text: string
  try {
    text = readFileSync(stateFile(root), 'utf8')
  } catch {
    return undefined
  }
  const value = parseJson(text)
  if (
    !value ||
    typeof value.workspaceId !== 'string' ||
    typeof value.createdWorkspace !== 'boolean' ||
    !isRecord(value.tabs) ||
    !isRecord(value.panes)
  ) {
    return undefined
  }
  return value as DevServersState
}

function writeState(root: string, state: DevServersState): void {
  mkdirSync(dirname(stateFile(root)), { recursive: true })
  writeFileSync(stateFile(root), `${JSON.stringify(state, null, 2)}\n`)
}

// A launch only talks to the herdr socket, so a lock this old was left by a crashed launcher.
const staleLockMs = 120_000

export const launchLockDir = (root: string): string => join(root, '.local/dev-servers/launch.lock')

function acquireLock(root: string): () => void {
  const lock = launchLockDir(root)
  mkdirSync(dirname(lock), { recursive: true })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      mkdirSync(lock)
      return () => {
        rmSync(lock, { recursive: true, force: true })
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      if (Date.now() - statSync(lock).mtimeMs < staleLockMs) {
        throw new Error('Another ./dev/servers is running for this worktree', { cause: err })
      }
      rmSync(lock, { recursive: true, force: true })
    }
  }
  throw new Error(`Could not take the launch lock ${lock}`)
}

function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

type Workspace = {
  id: string
  created: boolean
  /** Tab and root pane of a workspace this launcher just created, reusable for the first server. */
  spare?: { tabId: string; paneId: string }
}

function resolveWorkspace(herdr: HerdrRun, root: string): Workspace {
  const list = herdr(['worktree', 'list', '--cwd', root])
  const listed = field(list, 'worktrees')
  const entry = Array.isArray(listed)
    ? listed.find(worktree => {
        const path = field(worktree, 'path')
        return typeof path === 'string' && realPath(path) === realPath(root)
      })
    : undefined
  const open = field(entry, 'open_workspace_id')
  if (typeof open === 'string' && open !== '') return { id: open, created: false }

  // Never pass --label: for an already-open path it would rename the existing workspace.
  // A linked worktree cannot open workspaces itself; they start from the repo's primary workspace.
  const source = field(list, 'source', 'source_workspace_id')
  const from =
    typeof source === 'string' && source !== '' ? ['--workspace', source] : ['--cwd', root]
  const opened = herdr(['worktree', 'open', ...from, '--path', root, '--no-focus'])
  const id = requireString(field(opened, 'workspace', 'workspace_id'), 'workspace id')
  // Opened concurrently elsewhere: the workspace is not ours and has its own tabs.
  if (field(opened, 'already_open') === true) return { id, created: false }
  return {
    id,
    created: true,
    spare: {
      tabId: requireString(field(opened, 'tab', 'tab_id'), 'tab id'),
      paneId: requireString(field(opened, 'root_pane', 'pane_id'), 'pane id'),
    },
  }
}

export type LaunchOptions = {
  herdr: HerdrRun
  root: string
  focus: boolean
  /** Sets DEV_SERVERS_LOG_LEVEL=info for each server. */
  verbose: boolean
  log: (line: string) => void
}

/** Creates or restores one tab per server. Returns the tab ids in server order. */
export function launchServers({ herdr, root, focus, verbose, log }: LaunchOptions): string[] {
  const release = acquireLock(root)
  try {
    let state = readState(root)
    if (state && !workspaceExists(herdr, state.workspaceId)) state = undefined
    let spare: Workspace['spare']
    if (!state) {
      const workspace = resolveWorkspace(herdr, root)
      state = {
        workspaceId: workspace.id,
        createdWorkspace: workspace.created,
        tabs: {},
        panes: {},
      }
      spare = workspace.spare
      log(
        workspace.created
          ? `Opened workspace ${workspace.id} for this worktree`
          : `Using existing workspace ${workspace.id}`,
      )
    }
    const tabIds: string[] = []
    for (const name of servers) {
      let tabId = state.tabs[name]
      let paneId = state.panes[name]
      let start = false
      if (tabId === undefined || paneId === undefined || tabLabel(herdr, tabId) !== name) {
        if (spare) {
          ;({ tabId, paneId } = spare)
          spare = undefined
          herdr(['tab', 'rename', tabId, name])
        } else {
          const created = herdr([
            ...['tab', 'create', '--workspace', state.workspaceId, '--cwd', root],
            ...['--label', name, '--no-focus'],
          ])
          tabId = requireString(field(created, 'tab', 'tab_id'), 'tab id')
          paneId = requireString(field(created, 'root_pane', 'pane_id'), 'pane id')
        }
        state.tabs[name] = tabId
        state.panes[name] = paneId
        writeState(root, state)
        start = true
        log(`Created tab ${name}`)
      } else if (paneIsDead(herdr, paneId)) {
        start = true
        log(`Restarting dead server ${name}`)
      } else {
        log(`Keeping running server ${name}`)
      }
      if (start) {
        const level = verbose ? 'DEV_SERVERS_LOG_LEVEL=info ' : ''
        herdr(['pane', 'run', paneId, `${level}./dev/service-window ${name}`])
      }
      tabIds.push(tabId)
    }
    writeState(root, state)
    const first = tabIds[0]
    if (focus && first !== undefined) herdr(['tab', 'focus', first])
    return tabIds
  } finally {
    release()
  }
}
