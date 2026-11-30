import { mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

// A launch only talks to the herdr socket, so a lock this old was left by a crashed launcher.
const staleLockMs = 120_000

export const launchLockDir = (root: string): string => join(root, '.local/dev-servers/launch.lock')

export class LaunchLockHeldError extends Error {
  constructor(options?: ErrorOptions) {
    super('Another ./dev/servers is running for this worktree', options)
    this.name = 'LaunchLockHeldError'
  }
}

export type LockFs = {
  renameSync: (from: string, to: string) => void
}

const code = (err: unknown) => (err as NodeJS.ErrnoException).code
const isStale = (path: string) => Date.now() - statSync(path).mtimeMs >= staleLockMs

export function acquireLock(root: string, fs: LockFs = { renameSync }): () => void {
  const lock = launchLockDir(root)
  mkdirSync(dirname(lock), { recursive: true })
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      mkdirSync(lock)
      return () => {
        rmSync(lock, { recursive: true, force: true })
      }
    } catch (err) {
      if (code(err) !== 'EEXIST') throw err
      try {
        if (!isStale(lock)) throw new LaunchLockHeldError({ cause: err })
      } catch (statErr) {
        if (statErr instanceof LaunchLockHeldError) throw statErr
        if (code(statErr) === 'ENOENT') continue // released meanwhile: retry
        throw statErr
      }
      // Only one rename of the stale directory can succeed; the loser must not delete anything.
      const taken = `${lock}.stale-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
      try {
        fs.renameSync(lock, taken)
      } catch (renameErr) {
        if (code(renameErr) === 'ENOENT') continue // another launcher took it over first
        throw renameErr
      }
      if (!isStale(taken)) {
        // The lock was replaced by a live one between the age check and the rename: put it back.
        try {
          fs.renameSync(taken, lock)
        } catch {
          rmSync(taken, { recursive: true, force: true })
        }
        throw new LaunchLockHeldError({ cause: err })
      }
      rmSync(taken, { recursive: true, force: true })
    }
  }
  throw new Error(`Could not take the launch lock ${lock}`)
}
