import type { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeWithHerdr, herdrCloseTimeoutMs, runDeferredClose } from './deferred-herdr-close.mts'
import { staleLockMs } from './launch-lock.mts'
import { launchServers, servers } from './herdr-servers.mts'
import { createFakeHerdr } from './test-helpers/fake-herdr.mts'

describe('deferred herdr close', () => {
  let dir: string
  let closes: number
  const stateFile = () => join(dir, '.local/dev-servers/herdr.json')
  const lockDir = () => join(dir, '.local/dev-servers/launch.lock')
  const scheduled = '{"workspaceId":"wMain"}\n'

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'voucha-deferred-close-'))
    await mkdir(join(dir, '.local/dev-servers'), { recursive: true })
    closes = 0
    writeFileSync(stateFile(), scheduled)
  })

  afterEach(async () => {
    await rm(dir, { force: true, recursive: true })
  })

  const attempt = () =>
    runDeferredClose({
      root: dir,
      stateFile: stateFile(),
      lockDir: lockDir(),
      expectedState: scheduled,
      close: () => {
        closes++
      },
      lockWaitMs: 0,
      sleep: () => {},
    })

  it('closes and removes the unchanged state, releasing the lock', () => {
    expect(attempt()).toBe(true)
    expect(closes).toBe(1)
    expect(existsSync(stateFile())).toBe(false)
    expect(existsSync(lockDir())).toBe(false)
  })

  it('does nothing when a relaunch rewrote the state during the wait', () => {
    const relaunched = '{"workspaceId":"wMain","tabs":{"nextjs":"t9"}}\n'
    writeFileSync(stateFile(), relaunched)

    expect(attempt()).toBe(false)
    expect(closes).toBe(0)
    expect(readFileSync(stateFile(), 'utf8')).toBe(relaunched)
    expect(existsSync(lockDir())).toBe(false)
  })

  it('does nothing when the launch lock is held', () => {
    mkdirSync(lockDir())

    expect(attempt()).toBe(false)
    expect(closes).toBe(0)
    expect(readFileSync(stateFile(), 'utf8')).toBe(scheduled)
    expect(existsSync(lockDir())).toBe(true)
  })

  it('does nothing when a relaunch restarted dead panes and kept every id', () => {
    const fake = createFakeHerdr({ root: dir })
    const launch = () =>
      launchServers({ herdr: fake.herdr, root: dir, focus: false, verbose: false, log: () => {} })
    launch()
    const scheduledState = readFileSync(stateFile(), 'utf8')
    for (const name of servers) fake.killServer(name)
    launch()
    const relaunched = readFileSync(stateFile(), 'utf8')

    const closed = runDeferredClose({
      root: dir,
      stateFile: stateFile(),
      lockDir: lockDir(),
      expectedState: scheduledState,
      close: () => fake.herdr(['workspace', 'close', 'wNew']),
      lockWaitMs: 0,
      sleep: () => {},
    })

    expect(closed).toBe(false)
    expect(fake.workspaces.has('wNew')).toBe(true)
    expect(readFileSync(stateFile(), 'utf8')).toBe(relaunched)
  })

  it('closes without creating any directory when the worktree root was removed', async () => {
    await rm(dir, { force: true, recursive: true })

    expect(attempt()).toBe(true)
    expect(closes).toBe(1)
    expect(existsSync(dir)).toBe(false)
  })

  it('leaves a lock another owner took over while it was closing', () => {
    const closed = runDeferredClose({
      root: dir,
      stateFile: stateFile(),
      lockDir: lockDir(),
      expectedState: scheduled,
      close: () => {
        writeFileSync(
          join(lockDir(), 'owner'),
          JSON.stringify({ pid: 1, nonce: 'other', startedAt: 1 }),
        )
      },
      lockWaitMs: 0,
      sleep: () => {},
    })

    expect(closed).toBe(true)
    expect(existsSync(lockDir())).toBe(true)
  })

  it('bounds the herdr close well under the stale lock age', () => {
    const execute = vi.fn<(...args: unknown[]) => string | Buffer>(() => Buffer.alloc(0))
    closeWithHerdr('herdr', ['tab', 'close', 't1'], execute as typeof execFileSync)

    expect(execute.mock.calls).toEqual([
      ['herdr', ['tab', 'close', 't1'], { stdio: 'ignore', timeout: herdrCloseTimeoutMs }],
    ])
    expect(herdrCloseTimeoutMs).toBeLessThan(staleLockMs)
  })
})
