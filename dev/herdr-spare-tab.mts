import { realpathSync } from 'node:fs'
import { field, paneIsDead, type HerdrRun } from './herdr-client.mts'

function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/**
 * The lone idle shell tab herdr leaves in a freshly created worktree workspace: one tab with the
 * default label, one pane, sitting at the worktree root with nothing running. Anything else is the
 * user's.
 */
export function findIdleShellTab(
  herdr: HerdrRun,
  workspaceId: string,
  root: string,
): { tabId: string; paneId: string } | undefined {
  const tabs = field(herdr(['tab', 'list', '--workspace', workspaceId]), 'tabs')
  if (!Array.isArray(tabs) || tabs.length !== 1) return undefined
  const tab = tabs[0]
  const tabId = field(tab, 'tab_id')
  if (typeof tabId !== 'string' || field(tab, 'label') !== '1' || field(tab, 'pane_count') !== 1) {
    return undefined
  }
  const panes = field(herdr(['pane', 'list', '--workspace', workspaceId]), 'panes')
  const pane = Array.isArray(panes) ? panes.find(p => field(p, 'tab_id') === tabId) : undefined
  const paneId = field(pane, 'pane_id')
  const cwd = field(pane, 'foreground_cwd')
  if (typeof paneId !== 'string' || typeof cwd !== 'string' || realPath(cwd) !== realPath(root)) {
    return undefined
  }
  return paneIsDead(herdr, paneId) ? { tabId, paneId } : undefined
}
