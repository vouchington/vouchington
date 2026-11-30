import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launchServers, readState, servers, stateFile } from './herdr-servers.mts'
import { stopServers } from './stop-herdr-servers.mts'
import { createFakeHerdr } from './test-helpers/fake-herdr.mts'

describe('herdr dev servers', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'voucha-herdr-servers-'))
  })

  afterEach(async () => {
    await rm(root, { force: true, recursive: true })
  })

  const log = () => {}
  const launch = (fake: ReturnType<typeof createFakeHerdr>, extra = {}) =>
    launchServers({ herdr: fake.herdr, root, focus: false, verbose: false, log, ...extra })
  const stop = (fake: ReturnType<typeof createFakeHerdr>, caller = {}) =>
    stopServers({ herdr: fake.herdr, root, caller, log })

  describe('launching into an existing workspace', () => {
    it('adds one labelled tab per server without renaming or closing anything', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      launch(fake)

      expect(fake.tabLabels('wMain')).toEqual(['agent', ...servers])
      expect(fake.commandsNamed('tab', 'rename')).toEqual([])
      expect(fake.commandsNamed('worktree', 'open')).toEqual([])
      expect(fake.runs.map(run => run.command)).toEqual(
        servers.map(name => `./dev/service-window ${name}`),
      )
      expect(readState(root)).toMatchObject({ workspaceId: 'wMain', createdWorkspace: false })

      stop(fake)
      expect(fake.tabLabels('wMain')).toEqual(['agent'])
      expect(fake.workspaces.has('wMain')).toBe(true)
      expect(fake.commandsNamed('workspace', 'close')).toEqual([])
      expect(readState(root)).toBeUndefined()
    })

    it('passes the log level and focuses the first tab on request', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      launch(fake, { focus: true, verbose: true })

      expect(fake.runs[0]?.command).toBe('DEV_SERVERS_LOG_LEVEL=info ./dev/service-window nextjs')
      expect(fake.commandsNamed('tab', 'focus')).toEqual([
        ['tab', 'focus', readState(root)!.tabs.nextjs],
      ])
    })
  })

  describe('launching without an open workspace', () => {
    it('opens a workspace, reuses its root pane for the first server, and closes it on stop', () => {
      const fake = createFakeHerdr({ root })
      launch(fake)

      expect(fake.tabLabels('wNew')).toEqual([...servers])
      expect(fake.commandsNamed('tab', 'create')).toHaveLength(servers.length - 1)
      expect(fake.commandsNamed('tab', 'rename')).toHaveLength(1)
      expect(readState(root)).toMatchObject({ workspaceId: 'wNew', createdWorkspace: true })

      stop(fake)
      expect(fake.commandsNamed('workspace', 'close')).toEqual([['workspace', 'close', 'wNew']])
      expect(fake.workspaces.has('wNew')).toBe(false)
      expect(readState(root)).toBeUndefined()
    })

    it('treats a workspace that was already open as not ours', () => {
      const fake = createFakeHerdr({ root, alreadyOpenOnOpen: true })
      launch(fake)

      expect(readState(root)).toMatchObject({ workspaceId: 'wNew', createdWorkspace: false })
      expect(fake.commandsNamed('tab', 'rename')).toEqual([])
      expect(fake.commandsNamed('tab', 'create')).toHaveLength(servers.length)

      stop(fake)
      expect(fake.commandsNamed('workspace', 'close')).toEqual([])
      expect(fake.workspaces.has('wNew')).toBe(true)
    })
  })

  describe('rerunning the launcher', () => {
    it('restarts only a dead server', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      launch(fake)
      fake.runs.length = 0
      fake.killServer('worker')
      launch(fake)

      expect(fake.runs.map(run => run.command)).toEqual(['./dev/service-window worker'])
      expect(fake.commandsNamed('tab', 'create')).toHaveLength(servers.length)
    })

    it('recreates only a missing tab', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      launch(fake)
      fake.runs.length = 0
      fake.herdr(['tab', 'close', readState(root)!.tabs.lambdas!])
      launch(fake)

      expect(fake.runs.map(run => run.command)).toEqual(['./dev/service-window lambdas'])
      expect(fake.tabLabels('wMain')).toEqual(['agent', ...servers])
    })

    it('starts over when the recorded workspace is gone', () => {
      const fake = createFakeHerdr({ root })
      launch(fake)
      fake.herdr(['workspace', 'close', 'wNew'])
      fake.runs.length = 0
      launch(fake)

      expect(fake.runs).toHaveLength(servers.length)
      expect(readState(root)).toMatchObject({ createdWorkspace: true })
    })

    it('refuses to run while another launcher holds the lock', async () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      await mkdir(join(root, '.local/dev-servers/launch.lock'), { recursive: true })

      expect(() => launch(fake)).toThrow('Another ./dev/servers is running')
      expect(fake.calls).toEqual([])
    })
  })

  describe('stopping', () => {
    it('closes only recorded tabs whose label still matches', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      launch(fake)
      const { tabs } = readState(root)!
      fake.herdr(['tab', 'rename', tabs.backend!, 'my notes'])
      fake.herdr(['tab', 'close', tabs.lambdas!])
      fake.calls.length = 0
      stop(fake)

      expect(fake.commandsNamed('tab', 'close').map(call => call[2])).toEqual([
        tabs.nextjs,
        tabs.worker,
        tabs.cloudflare,
      ])
      expect(fake.tabLabels('wMain')).toEqual(['agent', 'my notes'])
    })

    it('closes the tab holding the caller last, after forgetting the state', async () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      launch(fake)
      const { tabs } = readState(root)!
      const stateForgotten: boolean[] = []
      const herdr: typeof fake.herdr = args => {
        if (args[0] === 'tab' && args[1] === 'close') stateForgotten.push(!readState(root))
        return fake.herdr(args)
      }
      stopServers({ herdr, root, caller: { tabId: tabs.backend }, log })

      expect(fake.commandsNamed('tab', 'close').at(-1)).toEqual(['tab', 'close', tabs.backend])
      expect(stateForgotten).toEqual([false, false, false, false, true])
      await expect(readFile(stateFile(root), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    })

    it('does nothing when no servers are recorded', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      stop(fake)
      expect(fake.calls).toEqual([])
    })
  })
})
