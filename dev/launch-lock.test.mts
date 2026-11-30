import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, utimesSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { acquireLock, launchLockDir, LaunchLockHeldError } from './launch-lock.mts'

describe('launch lock', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'voucha-launch-lock-'))
  })

  afterEach(async () => {
    await rm(root, { force: true, recursive: true })
  })

  const makeStale = () => {
    mkdirSync(launchLockDir(root), { recursive: true })
    const old = new Date(Date.now() - 600_000)
    utimesSync(launchLockDir(root), old, old)
  }

  it('refuses a fresh lock', () => {
    acquireLock(root)
    expect(() => acquireLock(root)).toThrow(LaunchLockHeldError)
  })

  it('takes over a stale lock and leaves no renamed copy behind', () => {
    makeStale()
    const release = acquireLock(root)
    expect(existsSync(launchLockDir(root))).toBe(true)
    expect(readdirSync(dirname(launchLockDir(root)))).toEqual(['launch.lock'])
    release()
    expect(existsSync(launchLockDir(root))).toBe(false)
  })

  it('lets only one of two takers of a stale lock win, and the loser deletes nothing', () => {
    makeStale()
    let loserRename = 0
    // Taker B wins the rename and holds the lock before taker A's rename runs.
    const winner = () => {
      const lock = launchLockDir(root)
      const taken = `${lock}.winner`
      renameSync(lock, taken)
      rmSync(taken, { recursive: true })
      return acquireLock(root)
    }
    let release: (() => void) | undefined
    expect(() =>
      acquireLock(root, {
        renameSync: (from, to) => {
          if (++loserRename === 1) release = winner()
          renameSync(from, to)
        },
      }),
    ).toThrow(LaunchLockHeldError)
    expect(release).toBeDefined()
    expect(existsSync(launchLockDir(root))).toBe(true)
  })

  it('retries without deleting when its rename finds the stale lock already taken', () => {
    makeStale()
    let calls = 0
    const release = acquireLock(root, {
      renameSync: (from, to) => {
        calls++
        // Another taker renamed and removed it first, so this rename fails with ENOENT.
        rmSync(from, { recursive: true })
        renameSync(from, to)
      },
    })
    expect(calls).toBe(1)
    expect(existsSync(launchLockDir(root))).toBe(true)
    release()
  })
})
