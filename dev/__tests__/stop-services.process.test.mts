import { once } from 'node:events'
import { spawn } from 'node:child_process'

import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createStopServicesFixtures } from '../test-helpers/stop-services-process.mts'

const { cleanup, makeFakeBin, makeRepo, runScript } = createStopServicesFixtures()

describe('dev/stop-services (process termination)', () => {
  afterEach(cleanup)

  it('terminates a worker-only backend process in the current worktree', async () => {
    const cwd = await makeRepo()
    const binDir = await makeFakeBin()
    const child = spawn(
      process.execPath,
      [
        '-e',
        'process.on("SIGTERM", () => process.exit(0)); process.stdin.resume(); process.stdout.write("ready")',
      ],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    )
    await once(child.stdout, 'data')
    const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      resolve => {
        child.once('exit', (code, signal) => resolve({ code, signal }))
      },
    )
    await runScript({
      binDir,
      cwd,
      env: {
        FAKE_DOCKER_PS: '',
        FAKE_LSOF_CWD: cwd,
        FAKE_PS_OUTPUT: `${child.pid} node --watch backend/entrypoints/worker-io/serve.mts\\n`,
      },
    })
    const exit = await exitPromise
    expect(exit).toEqual({ code: 0, signal: null })
  })

  it('stops its own process when this worktree is nested inside the main checkout', async () => {
    const cwd = await makeRepo()
    const binDir = await makeFakeBin()
    const child = spawn(
      process.execPath,
      [
        '-e',
        'process.on("SIGTERM", () => process.exit(0)); process.stdin.resume(); process.stdout.write("ready")',
      ],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    )
    await once(child.stdout, 'data')
    const exitPromise = new Promise<number | null>(resolve => {
      child.once('exit', code => {
        resolve(code)
      })
    })
    try {
      await runScript({
        binDir,
        cwd,
        env: {
          FAKE_DOCKER_PS: '',
          FAKE_LSOF_CWD: join(cwd, 'backend'),
          // The main checkout is an ancestor of this worktree, plus an unrelated sibling.
          FAKE_GIT_OTHER_WORKTREES: `${dirname(cwd)} ${join(dirname(cwd), 'sibling')}`,
          FAKE_PS_OUTPUT: `${child.pid} node --watch backend/entrypoints/worker-cpu/serve.mts\\n`,
        },
      })
      expect(await exitPromise).toBe(0)
    } finally {
      child.kill('SIGKILL')
    }
  })

  it('leaves a process alone when its cwd is inside a nested worktree', async () => {
    const cwd = await makeRepo()
    const binDir = await makeFakeBin()
    const nested = join(cwd, '.claude', 'worktrees', 'other')
    const child = spawn(
      process.execPath,
      [
        '-e',
        'process.on("SIGTERM", () => process.exit(0)); process.stdin.resume(); process.stdout.write("ready")',
      ],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    )
    try {
      const { stdout } = await runScript({
        binDir,
        cwd,
        env: {
          FAKE_DOCKER_PS: '',
          FAKE_LSOF_CWD: join(nested, 'backend'),
          FAKE_GIT_OTHER_WORKTREES: nested,
          FAKE_PS_OUTPUT: `${child.pid} node --watch backend/entrypoints/worker-cpu/serve.mts\\n`,
        },
      })
      expect(stdout).toContain('No backend worker-cpu processes running')
      expect(child.exitCode).toBeNull()
      expect(child.signalCode).toBeNull()
    } finally {
      child.kill('SIGKILL')
    }
  })
})
