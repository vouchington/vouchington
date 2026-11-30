import { spawn } from 'node:child_process'
import { open } from 'node:fs/promises'
import { userInfo } from 'node:os'

const FLOCK_BUSY_EXIT_CODE = 75

function flock(fd: number, options: readonly string[]): Promise<number> {
  // Descriptor 3 refers to the same open file in both processes. The parent retains the lock
  // after flock exits and releases it when it closes its descriptor.
  const child = spawn('flock', ['--exclusive', ...options, '3'], {
    stdio: ['ignore', 'inherit', 'inherit', fd],
  })
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (code === null) reject(new Error(`flock was interrupted by ${signal}`))
      else resolve(code)
    })
  })
}

/** Serialize local Linux EXPLAIN commands across worktrees using the per-user runtime directory. */
export async function withLocalExplainLock(run: () => Promise<void>): Promise<void> {
  if (process.env.CI || process.platform !== 'linux') return run()

  const path = `/run/user/${userInfo().uid}/voucha-explain.lock`
  await using lock = await open(path, 'a', 0o600)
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
