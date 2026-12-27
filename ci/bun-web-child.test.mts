import { spawnSync } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import { runWebChild } from '../test-helpers/bun-test/web-child.mts'

describe('Bun web integration coordinator', () => {
  it.each([0, 17])('starts tests after setup and cleans up on status %i', async exit => {
    let cleaned = false
    const result = await runWebChild(
      'node',
      ['-e', `process.exit(process.env.WORKER_READY ? ${exit} : 42)`],
      {
        setup: async () => {
          vi.stubEnv('WORKER_READY', 'ready')
          return async () => {
            vi.unstubAllEnvs()
            cleaned = true
          }
        },
      },
    )
    expect(result.status).toBe(exit)
    expect(cleaned).toBe(true)
  })

  it('cleans up when the test executable cannot start', async () => {
    let cleaned = false
    await expect(
      runWebChild('missing-web-integration-executable', [], {
        setup: async () => async () => {
          cleaned = true
        },
      }),
    ).rejects.toThrow('missing-web-integration-executable')
    expect(cleaned).toBe(true)
  })

  it('forwards termination to a running child before stack teardown', () => {
    // Only the coordinator receives the original signal. Bound the child lifetime even
    // if forwarding regresses, so the fixture cannot outlive the test indefinitely.
    const child = `
      const timer = setTimeout(() => console.log('expired'), 2000)
      process.once('SIGTERM', () => {
        clearTimeout(timer)
        console.log('stopped')
      })
      console.log('started')
      process.kill(Number(process.argv[1]), 'SIGTERM')
    `
    const runner = spawnSync(
      'node',
      [
        '--input-type=module',
        '-e',
        `
        import { runWebChild } from './test-helpers/bun-test/web-child.mts'
        const result = await runWebChild('node', ['-e', ${JSON.stringify(child)}, String(process.pid)], {
          setup: async () => async () => console.log('cleaned')
        })
        process.exitCode = result.status
      `,
      ],
      { encoding: 'utf8' },
    )
    expect(runner.stdout.trim().split(/\r?\n/)).toEqual(['started', 'stopped', 'cleaned'])
    expect(runner.status).toBe(1)
  })

  it('handles termination in a dedicated process without starting tests after interruption', () => {
    const runner = spawnSync(
      'node',
      [
        '--input-type=module',
        '-e',
        `
        import { runWebChild } from './test-helpers/bun-test/web-child.mts'
        const result = await runWebChild('node', ['-e', 'console.log("ran")'], {
          setup: async () => {
            process.emit('SIGTERM')
            return async () => console.log('cleaned')
          }
        })
        process.exitCode = result.status
      `,
      ],
      { encoding: 'utf8' },
    )
    expect(runner.stdout.trim()).toBe('cleaned')
    expect(runner.status).toBe(1)
  })
})
