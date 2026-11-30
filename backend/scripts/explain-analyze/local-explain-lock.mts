import { spawn } from 'node:child_process'
import { open } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { dirname } from 'node:path'

const FLOCK_BUSY_EXIT_CODE = 75

async function flock(fd: number, options: readonly string[]): Promise<number> {
  // Descriptor 3 refers to the same open file in both processes. The parent retains the lock
  // after flock exits and releases it when it closes its descriptor.
  const child = spawn('flock', ['--exclusive', ...options, '3'], {
    stdio: ['ignore', 'inherit', 'inherit', fd],
  })
  let interrupted: NodeJS.Signals | undefined
  const forwardSignal = (signal: NodeJS.Signals) => {
    interrupted = signal
    child.kill(signal)
  }
  // Forward cancellation before any application shutdown handler can exit.
  process.prependListener('SIGTERM', forwardSignal)
  process.prependListener('SIGINT', forwardSignal)
  try {
    return await new Promise<number>((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', (code, signal) => {
        const cancellation = interrupted ?? signal
        if (cancellation) reject(new Error(`flock was interrupted by ${cancellation}`))
        else if (code === null) reject(new Error('flock exited without an exit code'))
        else resolve(code)
      })
    })
  } finally {
    process.off('SIGTERM', forwardSignal)
    process.off('SIGINT', forwardSignal)
  }
}

/** Serialize local Linux EXPLAIN commands across worktrees using the per-user runtime directory. */
export async function withLocalExplainLock(
  run: () => Promise<void>,
  lockPath?: string,
): Promise<void> {
  const ci = process.env.CI
  if (ci === 'true' || ci === '1' || process.platform !== 'linux') return run()

  const path = lockPath ?? `/run/user/${userInfo().uid}/voucha-explain.lock`
  const inheritedLock = process.env.VOUCHA_EXPLAIN_LOCK_HELD
  if (inheritedLock === path) return run()
  await using lock = await open(path, 'a', 0o600).catch((err: unknown) => {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT')
      throw new Error(`EXPLAIN ANALYZE lock directory ${dirname(path)} is missing`, { cause: err })
    throw err
  })
  let code = await flock(lock.fd, [
    '--nonblock',
    '--conflict-exit-code',
    String(FLOCK_BUSY_EXIT_CODE),
  ])
  if (code === FLOCK_BUSY_EXIT_CODE) {
    console.error(
      `EXPLAIN ANALYZE is queued. Waiting for ${path}. An outer flock on this same file causes a deadlock. Drop the manual flock wrapper and rerun directly.`,
    )
    code = await flock(lock.fd, [])
  }
  if (code !== 0)
    throw new Error(`Could not acquire EXPLAIN ANALYZE lock ${path} (flock exit ${code})`)

  process.env.VOUCHA_EXPLAIN_LOCK_HELD = path
  try {
    await run()
  } finally {
    if (inheritedLock === undefined) Reflect.deleteProperty(process.env, 'VOUCHA_EXPLAIN_LOCK_HELD')
    else process.env.VOUCHA_EXPLAIN_LOCK_HELD = inheritedLock
  }
}
