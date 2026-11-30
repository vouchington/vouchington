import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { ownLock } from './launch-lock.mts'

// Well under staleLockMs, so a hung herdr cannot outlive the lock it is closed under.
export const herdrCloseTimeoutMs = 30_000

export function closeWithHerdr(
  herdrBin: string,
  closeArgs: string[],
  exec: typeof execFileSync = execFileSync,
): void {
  exec(herdrBin, closeArgs, { stdio: 'ignore', timeout: herdrCloseTimeoutMs })
}

export type DeferredCloseRun = {
  /** The worktree root. Once it is gone nothing can relaunch into it. */
  root: string
  stateFile: string
  lockDir: string
  /** The state file content stop-services scheduled the close against. */
  expectedState: string
  close: () => void
  /** Milliseconds to keep retrying a held launch lock. */
  lockWaitMs?: number
  sleep?: (ms: number) => void
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * Runs once the caller command has exited. A ./dev/servers launch in between reuses the recorded
 * workspace and rewrites the state, so close only while the state is unchanged, and hold the
 * launch lock (the one acquireLock in herdr-servers.mts takes) for the check, close and removal.
 * Returns whether it closed.
 */
export function runDeferredClose({
  root,
  stateFile,
  lockDir,
  expectedState,
  close,
  lockWaitMs = 10_000,
  sleep = sleepSync,
}: DeferredCloseRun): boolean {
  if (!existsSync(root)) {
    // dev/teardown removed the worktree: take no lock and create no directory (mkdir would
    // re-create the path), just close what held the command.
    try {
      close()
    } catch {
      return false
    }
    return true
  }
  mkdirSync(lockDir.slice(0, lockDir.lastIndexOf('/')), { recursive: true })
  const deadline = Date.now() + lockWaitMs
  let release: () => void
  for (;;) {
    try {
      mkdirSync(lockDir)
      release = ownLock(lockDir)
      break
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      if (Date.now() >= deadline) return false
      sleep(100)
    }
  }
  try {
    let current: string
    try {
      current = readFileSync(stateFile, 'utf8')
    } catch {
      return false
    }
    if (current !== expectedState) return false
    try {
      close()
    } catch {
      return false
    }
    rmSync(stateFile, { force: true })
    return true
  } finally {
    release()
  }
}

// argv: waitPid root stateFile lockDir expectedState herdrBin ...closeArgs
if (import.meta.main) {
  const [waitPid, root, stateFile, lockDir, expectedState, herdrBin, ...closeArgs] =
    process.argv.slice(2)
  if (waitPid && root && stateFile && lockDir && expectedState && herdrBin) {
    for (;;) {
      try {
        execFileSync('kill', ['-0', waitPid], { stdio: 'ignore' })
      } catch {
        break
      }
      sleepSync(200)
    }
    runDeferredClose({
      root,
      stateFile,
      lockDir,
      expectedState,
      close: () => {
        closeWithHerdr(herdrBin, closeArgs)
      },
    })
  }
}
