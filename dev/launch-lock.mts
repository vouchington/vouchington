import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// A launch only talks to the herdr socket, so an ownerless lock this old was left by a crash
// between mkdir and the owner write.
export const staleLockMs = 120_000

export const launchLockDir = (root: string): string => join(root, '.local/dev-servers/launch.lock')

export class LaunchLockHeldError extends Error {
  constructor(options?: ErrorOptions) {
    super('Another ./dev/servers is running for this worktree', options)
    this.name = 'LaunchLockHeldError'
  }
}

type Owner = { pid: number; nonce: string; startedAt: number }

export type LockFs = {
  renameSync: (from: string, to: string) => void
  /** Whether a process with this pid is running. */
  isAlive: (pid: number) => boolean
  now: () => number
  log: (line: string) => void
}

const defaultFs: LockFs = {
  renameSync,
  isAlive: pid => {
    try {
      execFileSync('kill', ['-0', String(pid)], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  },
  now: Date.now,
  log: line => console.error(line),
}

const code = (err: unknown) => (err as NodeJS.ErrnoException).code
const ownerFile = (dir: string) => join(dir, 'owner')

function readOwner(dir: string): Owner | undefined {
  try {
    const owner = JSON.parse(readFileSync(ownerFile(dir), 'utf8')) as Owner
    return typeof owner.nonce === 'string' && Number.isInteger(owner.pid) ? owner : undefined
  } catch {
    return undefined
  }
}

/** Stale when the owner process is gone, or when no readable owner appeared within staleLockMs. */
function isStale(dir: string, owner: Owner | undefined, fs: LockFs): boolean {
  if (owner) return !fs.isAlive(owner.pid)
  return fs.now() - statSync(dir).mtimeMs >= staleLockMs
}

/** Writes our owner token into a lock directory we just created; the release checks it is still ours. */
export function ownLock(lock: string, now: () => number = Date.now): () => void {
  const mine: Owner = { pid: process.pid, nonce: randomUUID(), startedAt: now() }
  const temp = `${ownerFile(lock)}.${mine.nonce}`
  writeFileSync(temp, JSON.stringify(mine))
  renameSync(temp, ownerFile(lock))
  return () => {
    // Never remove a lock another launcher took over from us.
    if (readOwner(lock)?.nonce === mine.nonce) rmSync(lock, { recursive: true, force: true })
  }
}

export function acquireLock(root: string, overrides: Partial<LockFs> = {}): () => void {
  const fs = { ...defaultFs, ...overrides }
  const lock = launchLockDir(root)
  mkdirSync(dirname(lock), { recursive: true })
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      mkdirSync(lock)
    } catch (err) {
      if (code(err) !== 'EEXIST') throw err
      let stale: Owner | undefined
      try {
        stale = readOwner(lock)
        if (!isStale(lock, stale, fs)) throw new LaunchLockHeldError({ cause: err })
      } catch (statErr) {
        if (statErr instanceof LaunchLockHeldError) throw statErr
        if (code(statErr) === 'ENOENT') continue // released meanwhile: retry
        throw statErr
      }
      takeOver(lock, stale, fs, err)
      continue
    }
    return ownLock(lock, fs.now)
  }
  throw new Error(`Could not take the launch lock ${lock}`)
}

/**
 * Moves the stale lock aside (only one rename can succeed) and deletes the copy once it still
 * holds the stale owner. A different owner means a live lock replaced it after we read it: it
 * is left where it was moved, never restored or deleted.
 * Accepted residual race, for local dev tooling: it needs a stale lock plus concurrent takers in a
 * narrow window. A lock replaced between reading the stale owner and the rename is moved away
 * from its live holder. On a token mismatch we leave that moved copy in place (restoring it is
 * unsafe too), so the lock path is empty and a third caller can take it while the holder still
 * runs. The token-checked release keeps one holder from deleting another's lock.
 */
function takeOver(lock: string, stale: Owner | undefined, fs: LockFs, cause: unknown): void {
  const taken = `${lock}.stale-${process.pid}-${randomUUID()}`
  try {
    fs.renameSync(lock, taken)
  } catch (err) {
    if (code(err) === 'ENOENT') return // another launcher took it over first
    throw err
  }
  if (readOwner(taken)?.nonce !== stale?.nonce) {
    fs.log(`Left a live launch lock that was moved aside at ${taken}`)
    throw new LaunchLockHeldError({ cause })
  }
  rmSync(taken, { recursive: true, force: true })
}
