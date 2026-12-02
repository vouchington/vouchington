import { HerdrError, type HerdrRun } from '../herdr-client.mts'

type FakeTab = { label: string; workspaceId: string; paneId: string; cwd: string }

/** In-memory stand-in for the herdr commands the dev server launcher uses. */
export function createFakeHerdr(options: {
  root: string
  /** Workspace already open for the root, as `herdr worktree list` reports it. */
  openWorkspaceId?: string
  /** `worktree open` reports `already_open` even though `worktree list` showed no workspace. */
  alreadyOpenOnOpen?: boolean
  /** Label of the tab in the pre-existing workspace; herdr names a fresh worktree's tab "1". */
  existingTabLabel?: string
}) {
  const calls: string[][] = []
  const tabs = new Map<string, FakeTab>()
  const workspaces = new Set<string>()
  const deadPanes = new Set<string>()
  const startedPanes = new Set<string>()
  const runs: { paneId: string; command: string }[] = []
  let nextId = 1
  let openWorkspaceId = options.openWorkspaceId

  const newTab = (workspaceId: string, label: string) => {
    const id = nextId++
    const tab = { label, workspaceId, paneId: `p${id}`, cwd: options.root }
    tabs.set(`t${id}`, tab)
    return { tab_id: `t${id}`, ...tab }
  }

  if (openWorkspaceId) {
    workspaces.add(openWorkspaceId)
    newTab(openWorkspaceId, options.existingTabLabel ?? 'agent')
  }

  const fail = (code: string): never => {
    throw new HerdrError(code, code)
  }

  const herdr: HerdrRun = args => {
    calls.push([...args])
    const [group, action, ...rest] = args
    const flag = (name: string) => rest[rest.indexOf(name) + 1]
    switch (`${group} ${action}`) {
      case 'worktree list':
        return {
          source: { source_workspace_id: 'wSource' },
          worktrees: [
            { path: '/elsewhere', open_workspace_id: 'wOther' },
            {
              path: options.root,
              ...(openWorkspaceId ? { open_workspace_id: openWorkspaceId } : {}),
            },
          ],
        }
      case 'worktree open': {
        if (rest.includes('--label')) throw new Error('worktree open must not pass --label')
        if (flag('--workspace') !== 'wSource')
          throw new Error('worktree open must start from the source workspace')
        const alreadyOpen = openWorkspaceId !== undefined || options.alreadyOpenOnOpen === true
        openWorkspaceId ??= 'wNew'
        workspaces.add(openWorkspaceId)
        const existing = [...tabs.entries()].find(([, tab]) => tab.workspaceId === openWorkspaceId)
        const root = existing
          ? { tab_id: existing[0], ...existing[1] }
          : newTab(openWorkspaceId, '1')
        return {
          already_open: alreadyOpen,
          workspace: { workspace_id: openWorkspaceId },
          tab: { tab_id: root.tab_id },
          root_pane: { pane_id: root.paneId },
        }
      }
      case 'workspace get':
        return workspaces.has(rest[0]!)
          ? { workspace: { workspace_id: rest[0] } }
          : fail('workspace_not_found')
      case 'workspace close': {
        workspaces.delete(rest[0]!)
        if (openWorkspaceId === rest[0]) openWorkspaceId = undefined
        for (const [id, tab] of tabs) if (tab.workspaceId === rest[0]) tabs.delete(id)
        return {}
      }
      case 'tab create': {
        const created = newTab(flag('--workspace')!, flag('--label')!)
        return { tab: { tab_id: created.tab_id }, root_pane: { pane_id: created.paneId } }
      }
      case 'tab list':
        return {
          tabs: [...tabs.entries()]
            .filter(([, tab]) => tab.workspaceId === flag('--workspace'))
            .map(([tabId, tab]) => ({ tab_id: tabId, label: tab.label, pane_count: 1 })),
        }
      case 'pane list':
        return {
          panes: [...tabs.entries()]
            .filter(([, tab]) => tab.workspaceId === flag('--workspace'))
            .map(([tabId, tab]) => ({
              pane_id: tab.paneId,
              tab_id: tabId,
              cwd: tab.cwd,
              foreground_cwd: tab.cwd,
            })),
        }
      case 'tab get': {
        const tab = tabs.get(rest[0]!) ?? fail('tab_not_found')
        return { tab: { tab_id: rest[0], label: tab.label, workspace_id: tab.workspaceId } }
      }
      case 'tab rename':
        ;(tabs.get(rest[0]!) ?? fail('tab_not_found')).label = rest.slice(1).join(' ')
        return {}
      case 'tab close':
        tabs.delete(rest[0]!)
        return {}
      case 'tab focus':
        return {}
      case 'pane run': {
        runs.push({ paneId: rest[0]!, command: rest.slice(1).join(' ') })
        deadPanes.delete(rest[0]!)
        startedPanes.add(rest[0]!)
        return {}
      }
      case 'pane process-info': {
        const paneId = flag('--pane')!
        const foreground =
          deadPanes.has(paneId) || !startedPanes.has(paneId)
            ? [{ pid: 100 }]
            : [{ pid: 100 }, { pid: 200 }]
        return { process_info: { shell_pid: 100, foreground_processes: foreground } }
      }
      default:
        throw new Error(`unexpected herdr command: ${args.join(' ')}`)
    }
  }

  return {
    herdr,
    calls,
    runs,
    tabs,
    workspaces,
    /** A server exited: only the shell is left in the pane. */
    killServer(label: string) {
      const tab = [...tabs.values()].find(candidate => candidate.label === label)
      if (!tab) throw new Error(`no tab ${label}`)
      deadPanes.add(tab.paneId)
    },
    tabLabels: (workspaceId: string) =>
      [...tabs.values()].flatMap(tab => (tab.workspaceId === workspaceId ? [tab.label] : [])),
    commandsNamed: (...prefix: string[]) =>
      calls.filter(call => call.slice(0, prefix.length).join(' ') === prefix.join(' ')),
  }
}
