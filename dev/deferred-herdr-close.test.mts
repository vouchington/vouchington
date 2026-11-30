import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runDeferredClose } from './deferred-herdr-close.mts'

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
})
