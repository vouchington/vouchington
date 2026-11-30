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
  let interrupted = false
  const terminate = () => {
    interrupted = true
    child.kill('SIGTERM')
  }
  // Forward cancellation before any application shutdown handler can exit.
  process.prependListener('SIGTERM', terminate)
  try {
    return await new Promise<number>((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', (code, signal) => {
        if (interrupted || code === null)
          reject(new Error(`flock was interrupted by ${signal ?? 'SIGTERM'}`))
        else resolve(code)
      })
    })
  } finally {
    process.off('SIGTERM', terminate)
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
    console.error(`EXPLAIN ANALYZE is queued. Waiting for ${path}.`)
    code = await flock(lock.fd, [])
  }
  if (code !== 0)
    throw new Error(`Could not acquire EXPLAIN ANALYZE lock ${path} (flock exit ${code})`)

  await run()
}
