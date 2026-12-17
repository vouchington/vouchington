import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acquireLock, launchLockDir, LaunchLockHeldError, staleLockMs } from './launch-lock.mts'

describe('launch lock', () => {
  let root: string
  const lock = () => launchLockDir(root)
  const owner = (dir: string) => join(dir, 'owner')
  const token = (pid: number, nonce: string) => JSON.stringify({ pid, nonce, startedAt: 1 })

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'voucha-launch-lock-'))
  })

  afterEach(async () => {
    await rm(root, { force: true, recursive: true })
  })

  const plantLock = (pid: number, nonce = 'theirs') => {
    mkdirSync(lock(), { recursive: true })
    writeFileSync(owner(lock()), token(pid, nonce))
  }
  const siblings = () => readdirSync(dirname(lock()))

  it('writes an owner token and releases only its own lock', () => {
    const release = acquireLock(root)
    expect(JSON.parse(readFileSync(owner(lock()), 'utf8')).pid).toBe(process.pid)
    release()
    expect(existsSync(lock())).toBe(false)
  })

  it('takes over a lock whose owner pid is dead', () => {
    plantLock(111)
    const release = acquireLock(root, { isAlive: () => false })
    expect(JSON.parse(readFileSync(owner(lock()), 'utf8')).nonce).not.toBe('theirs')
    expect(siblings()).toEqual(['launch.lock'])
    release()
  })

  it('refuses a lock whose owner pid is alive', () => {
    plantLock(111)
    expect(() => acquireLock(root, { isAlive: () => true })).toThrow(LaunchLockHeldError)
    expect(readFileSync(owner(lock()), 'utf8')).toBe(token(111, 'theirs'))
  })

  it('neither deletes nor restores a live lock it moved by mistake, and fails as held', () => {
    plantLock(111)
    const lines = vi.fn<(value: string) => void>()
    expect(() =>
      acquireLock(root, {
        isAlive: () => false,
        log: lines,
        renameSync: (from, to) => {
          // Another launcher took over and holds a fresh lock before this rename runs.
          rmSync(from, { recursive: true })
          mkdirSync(from)
          writeFileSync(owner(from), token(222, 'live'))
          renameSync(from, to)
        },
      }),
    ).toThrow(LaunchLockHeldError)
    expect(existsSync(lock())).toBe(false)
    const moved = siblings().filter(name => name.startsWith('launch.lock.stale-'))
    expect(moved).toHaveLength(1)
    expect(readFileSync(owner(join(dirname(lock()), moved[0]!)), 'utf8')).toBe(token(222, 'live'))
    expect(lines.mock.calls.flat().join('\n')).toContain(moved[0])
  })

  it('retries without deleting when its rename finds the stale lock already taken', () => {
    plantLock(111)
    const release = acquireLock(root, {
      isAlive: () => false,
      renameSync: from => {
        rmSync(from, { recursive: true })
        throw Object.assign(new Error('gone'), { code: 'ENOENT' })
      },
    })
    expect(existsSync(owner(lock()))).toBe(true)
    release()
  })

  it('leaves the lock alone on release when the owner token is not ours', () => {
    const release = acquireLock(root)
    writeFileSync(owner(lock()), token(222, 'foreign'))
    release()
    expect(readFileSync(owner(lock()), 'utf8')).toBe(token(222, 'foreign'))
  })

  it('treats a missing owner file as stale only after staleLockMs', () => {
    mkdirSync(lock(), { recursive: true })
    const base = Date.now()
    utimesSync(lock(), new Date(base), new Date(base))
    expect(() => acquireLock(root, { now: () => base + staleLockMs - 1 })).toThrow(
      LaunchLockHeldError,
    )
    const release = acquireLock(root, { now: () => base + staleLockMs })
    expect(existsSync(owner(lock()))).toBe(true)
    release()
  })
})
