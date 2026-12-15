import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { finished } from 'node:stream/promises'
import { describe, expect, it, vi } from 'vitest'
import {
  runStripeListener,
  type IngestStripeEventFn,
  type SpawnStripeProcess,
} from './listener.mts'
import { createFakeStripeEvent } from '../../test-helpers/stripe-listen-event.mts'

function createFakeChildProcess() {
  const emitter = new EventEmitter()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const kill = vi.fn<ChildProcess['kill']>(() => true)

  const child = Object.assign(emitter, {
    stdout,
    stderr,
    kill,
  }) as unknown as ChildProcess

  return { child, stdout, stderr, kill }
}

describe('runStripeListener', () => {
  const localEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/voucha',
    STRIPE_SECRET_KEY: 'sk_test_local',
  }

  it('spawns stripe listen with JSON format and dispatches events sequentially to ingest', async () => {
    const { child, stdout } = createFakeChildProcess()
    const spawnMock = vi.fn<SpawnStripeProcess>(() => child)
    const firstIngest = Promise.withResolvers<void>()
    const ingestMock = vi.fn<IngestStripeEventFn>(async event => {
      if (event.id === 'evt_1') await firstIngest.promise
      return {
        id: `rec_${event.id}`,
        stripe_event_id: event.id,
        status: 'received',
        is_new: event.id === 'evt_1',
      } as Awaited<ReturnType<IngestStripeEventFn>>
    })
    const log = vi.fn<(line: string) => void>()
    const logError = vi.fn<(...args: unknown[]) => void>()

    const handle = runStripeListener({
      env: localEnv,
      extraArgs: ['--events', 'invoice.paid'],
      spawn: spawnMock,
      ingest: ingestMock,
      log,
      logError,
    })

    expect(spawnMock).toHaveBeenCalledWith(
      'stripe',
      ['listen', '--format', 'JSON', '--color', 'off', '--events', 'invoice.paid'],
      { env: { ...localEnv, STRIPE_API_KEY: 'sk_test_local' }, stdio: ['ignore', 'pipe', 'pipe'] },
    )

    stdout.write(`${JSON.stringify(createFakeStripeEvent('evt_1', 'invoice.paid'))}\n`)
    stdout.write(`${JSON.stringify(createFakeStripeEvent('evt_2', 'invoice.paid'))}\n`)
    stdout.end()
    await finished(stdout)
    expect(ingestMock.mock.calls.map(([event]) => event.id)).toEqual(['evt_1'])
    firstIngest.resolve()
    child.emit('close', 0, null)

    await expect(handle.done).resolves.toBe(0)
    expect(logError).not.toHaveBeenCalled()
    expect(ingestMock.mock.calls.map(([event]) => event.id)).toEqual(['evt_1', 'evt_2'])
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      '[stripe:listen] ingested invoice.paid (evt_1) -> record=rec_evt_1 status=received',
      '[stripe:listen] duplicate invoice.paid (evt_2) -> record=rec_evt_2 status=received',
    ])
  })

  it('redacts a signing secret split across stderr chunks and preserves diagnostics', async () => {
    const { child, stderr } = createFakeChildProcess()
    const forwarded = new PassThrough()
    forwarded.setEncoding('utf8')
    const handle = runStripeListener({
      env: localEnv,
      spawn: () => child,
      ingest: vi.fn<IngestStripeEventFn>(),
      log: () => {},
      logError: () => {},
      stderr: forwarded,
    })

    stderr.write('Ready. Your webhook signing secret is wh')
    stderr.write('sec_sandbox_test (^C to quit)\n')
    stderr.end('Another Stripe diagnostic')
    await finished(stderr)
    child.emit('close', 0, null)

    await expect(handle.done).resolves.toBe(0)
    expect(forwarded.read()).toBe(
      'Ready. Your webhook signing secret is [redacted] (^C to quit)\nAnother Stripe diagnostic\n',
    )
  })

  it('requires a sandbox STRIPE_SECRET_KEY and hands it to the CLI as STRIPE_API_KEY', () => {
    const spawnMock = vi.fn<SpawnStripeProcess>(() => createFakeChildProcess().child)
    const base = {
      spawn: spawnMock,
      ingest: vi.fn<IngestStripeEventFn>(),
      log: () => {},
      logError: () => {},
    }
    const { STRIPE_SECRET_KEY: _omitted, ...withoutKey } = localEnv

    expect(() => runStripeListener({ ...base, env: withoutKey })).toThrow(/STRIPE_SECRET_KEY/)
    expect(() =>
      runStripeListener({ ...base, env: { ...localEnv, STRIPE_SECRET_KEY: 'sk_live_abc' } }),
    ).toThrow(/sandbox/)
    expect(spawnMock).not.toHaveBeenCalled()

    runStripeListener({
      ...base,
      env: { ...localEnv, STRIPE_API_KEY: 'sk_test_other_account' },
    })
    expect(spawnMock.mock.calls[0]?.[2].env?.STRIPE_API_KEY).toBe('sk_test_local')
  })

  it('refuses --live and skips events that are not sandbox events', async () => {
    const { child, stdout } = createFakeChildProcess()
    const spawnMock = vi.fn<SpawnStripeProcess>(() => child)
    const ingestMock = vi.fn<IngestStripeEventFn>()
    const logError = vi.fn<(...args: unknown[]) => void>()
    const base = {
      env: localEnv,
      spawn: spawnMock,
      ingest: ingestMock,
      log: () => {},
      logError,
    }

    expect(() => runStripeListener({ ...base, extraArgs: ['--live'] })).toThrow(/--live/)
    expect(() => runStripeListener({ ...base, extraArgs: ['--live=true'] })).toThrow(/--live/)
    expect(spawnMock).not.toHaveBeenCalled()

    const handle = runStripeListener(base)
    stdout.write(
      `${JSON.stringify({ ...createFakeStripeEvent('evt_live', 'invoice.paid'), livemode: true })}\n`,
    )
    stdout.end()
    child.emit('close', 0, null)

    await expect(handle.done).resolves.toBe(0)
    expect(ingestMock).not.toHaveBeenCalled()
    expect(logError.mock.calls[0]?.[0]).toContain('skipping live-mode event')
  })

  it('fails clearly when the stripe CLI binary is missing', async () => {
    const { child } = createFakeChildProcess()
    const handle = runStripeListener({
      env: localEnv,
      spawn: () => child,
      ingest: vi.fn<IngestStripeEventFn>(),
      log: () => {},
      logError: () => {},
    })

    const enoent = Object.assign(new Error('spawn stripe ENOENT'), { code: 'ENOENT' })
    child.emit('error', enoent)

    await expect(handle.done).rejects.toThrow(/Stripe CLI \("stripe"\) was not found/)
  })

  it('logs ingest errors without stopping subsequent events and drains on stop()', async () => {
    const { child, stdout, kill } = createFakeChildProcess()
    let releaseSecond!: () => void
    const secondPending = new Promise<void>(resolve => {
      releaseSecond = resolve
    })
    const logError = vi.fn<(...args: unknown[]) => void>()
    const ingestMock = vi
      .fn<IngestStripeEventFn>()
      .mockRejectedValueOnce(new Error('db write failed'))
      .mockImplementationOnce(async event => {
        await secondPending
        return {
          id: 'rec_2',
          stripe_event_id: event.id,
          status: 'received',
          is_new: true,
        } as Awaited<ReturnType<IngestStripeEventFn>>
      })

    const handle = runStripeListener({
      env: localEnv,
      spawn: () => child,
      ingest: ingestMock,
      log: () => {},
      logError,
    })

    stdout.write(`${JSON.stringify(createFakeStripeEvent('evt_fail', 'invoice.paid'))}\n`)
    stdout.write(`${JSON.stringify(createFakeStripeEvent('evt_ok', 'invoice.paid'))}\n`)

    const stopPromise = handle.stop()
    expect(kill.mock.calls).toEqual([['SIGINT']])
    child.emit('close', 0, null)

    const settled = vi.fn<() => void>()
    void stopPromise.then(settled)
    void handle.done.then(settled)
    // Let every already-queued microtask run: a close handler that skipped the ingest queue
    // would have settled both promises by now.
    for (let turn = 0; turn < 25; turn += 1) {
      await Promise.resolve()
    }
    expect(settled).not.toHaveBeenCalled()

    releaseSecond()
    await stopPromise
    expect(ingestMock).toHaveBeenCalledTimes(2)
    await expect(handle.done).resolves.toBe(0)
    expect(logError.mock.calls).toEqual([
      [
        expect.stringContaining(
          'STRIPE_API_KEY="${STRIPE_SECRET_KEY:?Load your sandbox key}" stripe events resend EVENT_ID',
        ),
        { eventId: 'evt_fail', eventType: 'invoice.paid', err: expect.any(Error) },
      ],
    ])
  })
})
