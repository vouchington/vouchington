import { readFileSync, rmSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { launchLockDir } from './launch-lock.mts'
import { launchServers, readState, servers, stateFile } from './herdr-servers.mts'
import type { DeferredClose } from './caller-command.mts'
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

    it('reuses the idle default tab of a herdr worktree workspace for the first server', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain', existingTabLabel: '1' })
      launch(fake)

      expect(fake.tabLabels('wMain')).toEqual([...servers])
      expect(fake.commandsNamed('tab', 'create')).toHaveLength(servers.length - 1)
      expect(readState(root)).toMatchObject({ workspaceId: 'wMain', createdWorkspace: false })

      stop(fake)
      expect(fake.commandsNamed('workspace', 'close')).toEqual([])
    })

    it('does not reuse a default tab that has something running', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain', existingTabLabel: '1' })
      fake.herdr(['pane', 'run', 'p1', 'claude'])
      launch(fake)

      expect(fake.tabLabels('wMain')).toEqual(['1', ...servers])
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

    describe('when the caller runs inside a recorded tab', () => {
      // stop-services (300) <- reset (200) <- pane shell (100, as the fake reports it)
      const ancestry = new Map([
        [300, 200],
        [200, 100],
      ])
      const parentOf = (pid: number) => ancestry.get(pid)

      const setup = () => {
        const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
        launch(fake)
        const { tabs } = readState(root)!
        const deferred = vi.fn<(value: DeferredClose) => void>()
        const run = (extra: Partial<Parameters<typeof stopServers>[0]> = {}) =>
          stopServers({
            herdr: fake.herdr,
            root,
            caller: { tabId: tabs.backend, paneId: 'p1' },
            log,
            pid: 300,
            parentOf,
            deferClose: deferred,
            ...extra,
          })
        return { fake, tabs, deferred, run }
      }
      const stateExists = () => readState(root) !== undefined

      it('closes other tabs inline and defers the caller tab to its top-level command', () => {
        const { fake, tabs, deferred, run } = setup()
        run()

        expect(fake.commandsNamed('tab', 'close').map(call => call[2])).toEqual([
          ...servers.filter(name => name !== 'backend').map(name => tabs[name]),
        ])
        expect(fake.tabs.has(tabs.backend!)).toBe(true)
        expect(deferred).toHaveBeenCalledExactlyOnceWith({
          waitPid: 200,
          closeArgs: ['tab', 'close', tabs.backend],
          root,
          stateFile: stateFile(root),
          expectedState: readFileSync(stateFile(root), 'utf8'),
          lockDir: launchLockDir(root),
        })
      })

      it('keeps the state file until the deferred close runs', () => {
        const { run } = setup()
        run()
        expect(stateExists()).toBe(true)
      })

      it('lets the parent command keep running past stop-services: the close waits for its pid', () => {
        const alive = new Set([200])
        const order = vi.fn<(value: string) => void>()
        const { fake, tabs, run } = setup()
        run({
          deferClose: options => {
            // Model the detached watcher: it closes only once the waited-on pid is gone.
            const watcher = () => {
              if (alive.has(options.waitPid)) {
                order('still waiting')
                return
              }
              fake.herdr(options.closeArgs)
              rmSync(options.stateFile, { force: true })
              order('closed')
            }
            watcher()
            alive.delete(options.waitPid)
            order('parent finished')
            watcher()
          },
        })

        expect(order.mock.calls.flat()).toEqual(['still waiting', 'parent finished', 'closed'])
        expect(fake.tabs.has(tabs.backend!)).toBe(false)
        expect(stateExists()).toBe(false)
      })

      it('leaves the caller tab open and the state in place when the command is unidentifiable', () => {
        const { fake, tabs, deferred, run } = setup()
        const lines = vi.fn<(value: string) => void>()
        run({ parentOf: () => undefined, log: lines })

        expect(deferred).not.toHaveBeenCalled()
        expect(fake.tabs.has(tabs.backend!)).toBe(true)
        expect(stateExists()).toBe(true)
        expect(lines.mock.calls.flat().join('\n')).toContain(
          'Could not identify the caller command',
        )
      })

      it('leaves the caller tab open when the caller pane is unknown', () => {
        const { fake, tabs, deferred, run } = setup()
        run({ caller: { tabId: tabs.backend } })

        expect(deferred).not.toHaveBeenCalled()
        expect(fake.tabs.has(tabs.backend!)).toBe(true)
      })

      it('keeps the state file when an inline close fails', () => {
        const { fake, run } = setup()
        expect(() =>
          run({
            herdr: args => {
              if (args[0] === 'tab' && args[1] === 'close') throw new Error('boom')
              return fake.herdr(args)
            },
          }),
        ).toThrow('boom')
        expect(stateExists()).toBe(true)
      })
    })

    it('removes the state file once nothing runs in the caller', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      launch(fake)
      stop(fake)
      expect(readState(root)).toBeUndefined()
    })

    it('does nothing when no servers are recorded', () => {
      const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
      stop(fake)
      expect(fake.calls).toEqual([])
    })
  })
})
