import { once } from 'node:events'
import { spawn } from 'node:child_process'

import { afterEach, describe, expect, it } from 'vitest'

import { createStopServicesFixtures } from '../test-helpers/stop-services-process.mts'

const { cleanup, makeFakeBin, makeRepo, runScript } = createStopServicesFixtures()

describe('dev/stop-services (process termination)', () => {
  afterEach(cleanup)

  it('terminates a port listener from a current worktree subdirectory', async () => {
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
        FAKE_LSOF_3900: String(child.pid),
        FAKE_LSOF_CWD: `${cwd}/web`,
      },
    })
    const exit = await exitPromise
    expect(exit).toEqual({ code: 0, signal: null })
  })
})
