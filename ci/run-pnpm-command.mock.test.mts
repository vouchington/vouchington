import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface SpawnCall {
  command: string
  args: string[]
  cwd: string | undefined
  env: NodeJS.ProcessEnv
  stdin: unknown
}

type MockSpawn = (
  command: string,
  args?: readonly string[],
  options?: { cwd?: string; env?: NodeJS.ProcessEnv; stdio?: unknown },
) => ReturnType<typeof import('node:child_process').spawn>

interface MockChildProcess extends EventEmitter {
  stderr: EventEmitter
}

let spawnCalls: SpawnCall[] = []

// Every knob below is read from `process.env` at call time rather than a shared module-scope
// variable, so each test can configure the mock from inside its own `it()` body without
// reassigning state another test could observe.
function readMockChildExitCode(): number {
  const raw = process.env.VOUCHINGTON_MOCK_CHILD_EXIT_CODE
  return raw ? Number(raw) : 0
}

function readMockChildStderrLines(): string[] {
  const raw = process.env.VOUCHINGTON_MOCK_CHILD_STDERR_LINES
  return raw ? (JSON.parse(raw) as string[]) : []
}

vi.mock<typeof import('node:child_process')>(
  import('node:child_process'),
  () =>
    ({
      spawn: vi.fn<MockSpawn>((command, args, options) => {
        spawnCalls = [
          ...spawnCalls,
          {
            command,
            args: Array.isArray(args) ? args.map(String) : [],
            cwd: typeof options?.cwd === 'string' ? options.cwd : undefined,
            env: options?.env ?? {},
            stdin: Array.isArray(options?.stdio) ? options.stdio[0] : undefined,
          },
        ]
        const child = new EventEmitter() as unknown as MockChildProcess
        child.stderr = new EventEmitter()
        queueMicrotask(() => {
          for (const line of readMockChildStderrLines()) {
            child.stderr.emit('data', Buffer.from(`${line}\n`))
          }
          // 'close' matches the real Node contract the source now relies on: it fires only after
          // all stdio 'data' events (emitted synchronously above) have already been delivered.
          child.emit('close', readMockChildExitCode())
        })
        return child as unknown as ReturnType<typeof import('node:child_process').spawn>
      }),
    }) as unknown as typeof import('node:child_process'),
)

describe('run-pnpm-command', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    vi.resetModules()
    spawnCalls = []
    process.env = { ...originalEnv }
    delete process.env.VOUCHINGTON_MOCK_CHILD_EXIT_CODE
    delete process.env.VOUCHINGTON_MOCK_CHILD_STDERR_LINES
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('runs pnpm with the caller cwd and env', async () => {
    const { runPnpm } = await import('./run-pnpm-command.mts')

    await runPnpm('/repo', ['--dir', 'web', 'build'], { NODE_ENV: 'production' })

    expect(spawnCalls).toEqual([
      expect.objectContaining({ command: 'pnpm', args: ['--dir', 'web', 'build'], cwd: '/repo' }),
    ])
    expect(spawnCalls[0]!.env.NODE_ENV).toBe('production')
    // GitHub Actions keeps the step stdin open. A child that reads it waits forever, and the
    // composite step timeout did not reap that process group (merge-group run 37572766026).
    expect(spawnCalls[0]!.stdin).toBe('ignore')
  })

  it('rejects when the child process exits non-zero', async () => {
    process.env.VOUCHINGTON_MOCK_CHILD_EXIT_CODE = '1'
    const { runPnpm } = await import('./run-pnpm-command.mts')

    await expect(runPnpm('/repo', ['--dir', 'web', 'build'])).rejects.toThrow(
      'pnpm --dir web build failed with exit code 1',
    )
  })

  it('forwards stderr line-by-line to onStderrLine while still writing every byte to real stderr', async () => {
    process.env.VOUCHINGTON_MOCK_CHILD_STDERR_LINES = JSON.stringify(['compiling...', 'done'])
    const writeSpy = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    let seenLines: string[] = []

    try {
      const { runPnpm } = await import('./run-pnpm-command.mts')

      await runPnpm(
        '/repo',
        ['--dir', 'web', 'build'],
        {},
        {
          onStderrLine: line => {
            seenLines = [...seenLines, line]
          },
        },
      )

      expect(seenLines).toEqual(['compiling...', 'done'])
      expect(writeSpy.mock.calls.some(([chunk]) => String(chunk).includes('compiling...'))).toBe(
        true,
      )
    } finally {
      writeSpy.mockRestore()
    }
  })
})
