import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { waitForRealGlideEvent } from '../../test-helpers/real-glide-terminal-deadline.mts'

const fixture = fileURLToPath(new URL('./fixtures/local-explain-lock-child.mts', import.meta.url))

function startLockProcess(lockPath: string, eventPath: string, role: 'holder' | 'waiter') {
  const child = spawn(process.execPath, [fixture, lockPath, eventPath, role], {
    env: { ...process.env, CI: 'false' },
  })
  const acquired = once(child.stdout, 'data').then(([line]) => String(line))
  const closed = once(child, 'close')
  return { child, acquired, closed }
}

describe('local EXPLAIN lock', () => {
  // oxlint-disable-next-line no-mistakes/test-no-skips -- The production file lock runs only on Linux.
  it.skipIf(process.platform !== 'linux')('serializes EXPLAIN work across processes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'voucha-explain-lock-'))
    const lockPath = join(directory, 'explain.lock')
    const eventPath = join(directory, 'events')
    const holder = startLockProcess(lockPath, eventPath, 'holder')
    let waiter: ReturnType<typeof startLockProcess> | undefined
    try {
      const holderStarted = await waitForRealGlideEvent(
        Promise.race([holder.acquired, holder.closed]),
        'holder acquisition',
      )
      expect(holderStarted).toBe('acquired\n')

      waiter = startLockProcess(lockPath, eventPath, 'waiter')
      const queued = once(waiter.child.stderr, 'data').then(([line]) => String(line))
      const waiterStarted = await waitForRealGlideEvent(
        Promise.race([queued, waiter.acquired, waiter.closed]),
        'waiter contention',
      )
      expect(waiterStarted).toContain(`EXPLAIN ANALYZE is queued. Waiting for ${lockPath}.`)
      expect(waiterStarted).toContain('Drop the manual flock wrapper and rerun directly.')

      holder.child.stdin.end()
      const waiterAcquired = await waitForRealGlideEvent(
        Promise.race([waiter.acquired, waiter.closed]),
        'waiter acquisition',
      )
      expect(waiterAcquired).toBe('acquired\n')
      waiter.child.stdin.end()
      await expect(
        waitForRealGlideEvent(Promise.all([holder.closed, waiter.closed]), 'lock process exits'),
      ).resolves.toEqual([
        [0, null],
        [0, null],
      ])
      await expect(readFile(eventPath, 'utf8')).resolves.toBe(
        'holder acquired\nnested acquired\nholder releasing\nwaiter acquired\nwaiter releasing\n',
      )
    } finally {
      waiter?.child.kill()
      holder.child.kill()
      try {
        await waitForRealGlideEvent(
          Promise.allSettled([holder.closed, waiter?.closed]),
          'lock process cleanup',
        )
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }
  })
})
