import { describe, expect, it, vi } from 'vitest'
import { runValkeyAdminCommand, type ValkeyAdminRuntime } from './valkey-admin-command.mts'

const DIAGNOSTIC_RESULT = {
  memory: {
    usedMemoryBytes: 100,
    usedMemoryRssBytes: 120,
    usedMemoryPeakBytes: 140,
    maxmemoryBytes: 1_000,
    maxmemoryPolicy: 'noeviction',
    usedMemoryDatasetBytes: null,
    lazyfreePendingObjects: 0,
    memFragmentationRatio: 1.2,
  },
  observedFlushTargetKeyCounts: {
    caches: 1,
    'recently-viewed': 2,
    blooms: 3,
    'rate-limiter': 4,
    'dynamic-config': 5,
    sessions: 6,
    queues: 7,
    unclassified: 8,
  },
}

function makeRuntime(record: (event: string) => void, operationError?: Error): ValkeyAdminRuntime {
  return {
    async diagnose() {
      record('diagnose')
      if (operationError) throw operationError
      return DIAGNOSTIC_RESULT
    },
    async flushConcern(concern, opts) {
      record(`flush:${concern}:${opts.force}`)
      if (operationError) throw operationError
      return { concern, keysRemoved: 3 }
    },
    async flushQueues() {
      record('flush:queues')
      if (operationError) throw operationError
      return { concern: 'queues', keysRemoved: null }
    },
    async shutdown() {
      record('shutdown')
    },
  }
}

function makeIO() {
  const stdout = vi.fn<(value: string) => void>()
  const stderr = vi.fn<(value: string) => void>()
  return {
    get stdout() {
      return stdout.mock.calls.map(([value]) => value)
    },
    get stderr() {
      return stderr.mock.calls.map(([value]) => value)
    },
    io: { stdout, stderr },
  }
}

async function runCommand(
  argv: Parameters<typeof runValkeyAdminCommand>[0],
  env: Parameters<typeof runValkeyAdminCommand>[1],
) {
  const record = vi.fn<(event: string) => void>()
  const output = makeIO()
  const exitCode = await runValkeyAdminCommand(
    argv,
    env,
    async () => {
      record('load')
      return makeRuntime(record)
    },
    output.io,
  )
  return { ...output, exitCode, events: record.mock.calls.map(([event]) => event) }
}

async function expectRejectedCommand(
  argv: Parameters<typeof runValkeyAdminCommand>[0],
  env: Parameters<typeof runValkeyAdminCommand>[1],
  message: string,
) {
  const result = await runCommand(argv, env)
  expect(result.exitCode).toBe(2)
  expect(result.stderr[0]).toContain(message)
}

describe('Valkey admin command', () => {
  it('prints help with exit code 0 without loading runtime dependencies', async () => {
    let loads = 0
    const output = makeIO()
    const exitCode = await runValkeyAdminCommand(
      ['--help'],
      {},
      async () => {
        loads += 1
        return makeRuntime(vi.fn())
      },
      output.io,
    )

    expect(exitCode).toBe(0)
    expect(loads).toBe(0)
    expect(output.stdout).toHaveLength(1)
    expect(output.stdout[0]).toContain('valkey-admin.mts diagnose')
    expect(output.stderr).toEqual([])
  })

  it('rejects missing, unknown, duplicate, and misplaced arguments with exit code 2', async () => {
    for (const argv of [
      [],
      ['unknown'],
      ['diagnose', '--force'],
      ['flush', 'unknown'],
      ['flush', 'caches', '--confirm'],
      ['flush', 'caches', '--unknown'],
      ['flush', 'caches', '--confirm', 'x', '--confirm', 'x'],
    ]) {
      const output = makeIO()
      const exitCode = await runValkeyAdminCommand(
        argv,
        { ENVIRONMENT: 'staging' },
        async () => {
          throw new Error('runtime must not load')
        },
        output.io,
      )
      expect(exitCode).toBe(2)
      expect(output.stdout).toEqual([])
      expect(output.stderr).toHaveLength(1)
    }
  })

  it('uses the process console when command IO is not supplied', async () => {
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {})
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await runValkeyAdminCommand(['--help'], {}, async () => makeRuntime(vi.fn()))).toBe(0)
      expect(await runValkeyAdminCommand([], {}, async () => makeRuntime(vi.fn()))).toBe(2)
      expect(stdout).toHaveBeenCalledOnce()
      expect(stderr).toHaveBeenCalledOnce()
    } finally {
      stdout.mockRestore()
      stderr.mockRestore()
    }
  })

  it('accepts staging and production and allows test only under NODE_ENV=test', async () => {
    const staging = await runCommand(['diagnose'], { ENVIRONMENT: 'staging' })
    expect(staging.exitCode).toBe(0)
    expect(JSON.parse(staging.stdout[0] ?? 'null')).toMatchObject({ environment: 'staging' })
    expect(staging.events).toEqual(['load', 'diagnose', 'shutdown'])

    for (const environment of ['production', 'test'] as const) {
      const result = await runCommand(['diagnose'], {
        ENVIRONMENT: environment,
        ...(environment === 'test' && { NODE_ENV: 'test' }),
      })
      expect(result.exitCode).toBe(0)
      expect(JSON.parse(result.stdout[0] ?? 'null')).toMatchObject({ environment })
    }

    const rejectedOutput = makeIO()
    await expect(
      runValkeyAdminCommand(
        ['diagnose'],
        { ENVIRONMENT: 'test' },
        async () => {
          throw new Error('runtime must not load')
        },
        rejectedOutput.io,
      ),
    ).resolves.toBe(2)
    expect(rejectedOutput.stderr[0]).toContain('ENVIRONMENT must be staging or production')
  })

  it('requires an environment-bound confirmation for every flush', async () => {
    const message = 'Confirmation must be exactly: FLUSH staging VALKEY caches'
    await expectRejectedCommand(['flush', 'caches'], { ENVIRONMENT: 'staging' }, message)
    await expectRejectedCommand(
      ['flush', 'caches', '--confirm', 'FLUSH production VALKEY caches'],
      { ENVIRONMENT: 'staging' },
      message,
    )

    const accepted = await runCommand(
      ['flush', 'caches', '--confirm', 'FLUSH staging VALKEY caches'],
      { ENVIRONMENT: 'staging' },
    )
    expect(accepted.exitCode).toBe(0)
    expect(accepted.events).toContain('flush:caches:false')
  })

  it('requires force only for sessions and rejects it for every other concern', async () => {
    await expectRejectedCommand(
      ['flush', 'sessions', '--confirm', 'FLUSH production VALKEY sessions'],
      { ENVIRONMENT: 'production' },
      'Flushing sessions requires --force',
    )

    const accepted = await runCommand(
      ['flush', 'sessions', '--force', '--confirm', 'FLUSH production VALKEY sessions'],
      { ENVIRONMENT: 'production' },
    )
    expect(accepted.exitCode).toBe(0)
    expect(accepted.events).toContain('flush:sessions:true')

    await expectRejectedCommand(
      ['flush', 'queues', '--force', '--confirm', 'FLUSH production VALKEY queues'],
      { ENVIRONMENT: 'production' },
      '--force is allowed only for sessions',
    )
  })

  it('writes one schema-version 1 diagnose JSON document before shutting down quietly', async () => {
    const record = vi.fn<(event: string) => void>()
    const output = makeIO()
    const exitCode = await runValkeyAdminCommand(
      ['diagnose'],
      { ENVIRONMENT: 'staging' },
      async () => makeRuntime(record),
      {
        stdout(value) {
          record('stdout')
          output.io.stdout(value)
        },
        stderr: output.io.stderr,
      },
      () => new Date('2026-07-31T12:00:00.000Z'),
    )

    expect(exitCode).toBe(0)
    expect(record.mock.calls.map(([event]) => event)).toEqual(['diagnose', 'stdout', 'shutdown'])
    expect(output.stderr).toEqual([])
    expect(output.stdout).toHaveLength(1)
    expect(JSON.parse(output.stdout[0]!)).toEqual({
      schemaVersion: 1,
      operation: 'diagnose',
      environment: 'staging',
      timestamp: '2026-07-31T12:00:00.000Z',
      ...DIAGNOSTIC_RESULT,
    })
  })

  it('dispatches service and queue flushes and writes the versioned result', async () => {
    const serviceOutput = await runCommand(
      ['flush', 'blooms', '--confirm', 'FLUSH staging VALKEY blooms'],
      { ENVIRONMENT: 'staging' },
    )
    expect(serviceOutput.exitCode).toBe(0)
    const serviceEvents = serviceOutput.events
    expect(serviceEvents).toEqual(['load', 'flush:blooms:false', 'shutdown'])
    expect(JSON.parse(serviceOutput.stdout[0]!)).toMatchObject({
      schemaVersion: 1,
      operation: 'flush',
      environment: 'staging',
      concern: 'blooms',
      keysRemoved: 3,
    })

    const queueOutput = await runCommand(
      ['flush', 'queues', '--confirm', 'FLUSH production VALKEY queues'],
      { ENVIRONMENT: 'production' },
    )
    const queueEvents = queueOutput.events
    expect(queueEvents).toEqual(['load', 'flush:queues', 'shutdown'])
    expect(JSON.parse(queueOutput.stdout[0]!)).toMatchObject({
      concern: 'queues',
      keysRemoved: null,
    })
  })

  it('returns exit code 1, writes only stderr, and still shuts down after an operational failure', async () => {
    const record = vi.fn<(event: string) => void>()
    const output = makeIO()
    const exitCode = await runValkeyAdminCommand(
      ['diagnose'],
      { ENVIRONMENT: 'production' },
      async () =>
        makeRuntime(
          record,
          new Error('Unable to connect to rediss://admin:secret@valkey.voucha.ai:6380/0'),
        ),
      output.io,
    )

    expect(exitCode).toBe(1)
    expect(record.mock.calls.map(([event]) => event)).toEqual(['diagnose', 'shutdown'])
    expect(output.stdout).toEqual([])
    expect(output.stderr).toEqual(['Valkey admin operation failed'])
    expect(output.stderr.join('\n')).not.toContain('admin:secret')
  })
})
