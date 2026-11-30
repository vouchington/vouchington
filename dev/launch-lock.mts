import { mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

// A launch only talks to the herdr socket, so a lock this old was left by a crashed launcher.
const staleLockMs = 120_000

export const launchLockDir = (root: string): string => join(root, '.local/dev-servers/launch.lock')

export function acquireLock(root: string): () => void {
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
