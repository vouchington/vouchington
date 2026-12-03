import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import {
  STRIPE_LISTEN_ARGS,
  assertLocalStripeListenEnv,
  runStripeListener,
  stripeListenExtraArgs,
  type IngestStripeEventFn,
  type SpawnStripeProcess,
} from './listener.mts'
import { createStripeEventStreamParser, type LocalStripeEvent } from './parser.mts'

function createFakeStripeEvent(id = 'evt_test_1', type = 'invoice.paid'): LocalStripeEvent {
  return {
    id,
    object: 'event',
    api_version: '2025-09-30.clover',
    created: 1_760_000_000,
    data: { object: { id: 'in_test_1', object: 'invoice' } },
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
  } as unknown as LocalStripeEvent
}

function createFakeChildProcess(): {
  child: ChildProcess
  stdout: PassThrough
  stderr: PassThrough
  killCalls: Array<NodeJS.Signals | number | undefined>
} {
  const emitter = new EventEmitter()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const killCalls: Array<NodeJS.Signals | number | undefined> = []

  const child = Object.assign(emitter, {
    stdout,
    stderr,
    kill(signal?: NodeJS.Signals | number) {
      killCalls.push(signal)
      return true
    },
  }) as unknown as ChildProcess

  return { child, stdout, stderr, killCalls }
}

describe('assertLocalStripeListenEnv', () => {
  it.each(['localhost', '127.0.0.1', '[::1]'])(
    'accepts local development DATABASE_URL on %s',
    host => {
      expect(() =>
        assertLocalStripeListenEnv({
          NODE_ENV: 'development',
          DATABASE_URL: `postgres://postgres:postgres@${host}:5432/voucha`,
        }),
      ).not.toThrow()
    },
  )

  it('rejects production or staging environments', () => {
    expect(() =>
      assertLocalStripeListenEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/voucha',
      }),
    ).toThrow(/NODE_ENV=production/)

    expect(() =>
      assertLocalStripeListenEnv({
        ENVIRONMENT: 'staging',
        DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/voucha',
      }),
    ).toThrow(/ENVIRONMENT=staging/)
  })

  it('rejects missing, remote, or libpq-overridden DATABASE_URL', () => {
    expect(() => assertLocalStripeListenEnv({ NODE_ENV: 'development' })).toThrow(/DATABASE_URL/)
    expect(() =>
      assertLocalStripeListenEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://user:pass@db.voucha.internal:5432/voucha',
      }),
    ).toThrow(/local PostgreSQL/)
    expect(() =>
      assertLocalStripeListenEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://localhost:5432/voucha?hostaddr=198.51.100.2',
      }),
    ).toThrow(/local PostgreSQL/)
  })
})

describe('createStripeEventStreamParser', () => {
  it('parses single-line, multi-line chunked JSON events, and strings containing braces', () => {
    const events: LocalStripeEvent[] = []
    const malformed: Array<{ raw: string; error: unknown }> = []
    const parser = createStripeEventStreamParser({
      onEvent: event => events.push(event),
      onMalformed: (raw, error) => malformed.push({ raw, error }),
    })

    const singleLine = JSON.stringify(createFakeStripeEvent('evt_single', 'invoice.paid'))
    const multiLine = JSON.stringify(
      {
        ...createFakeStripeEvent('evt_multi', 'customer.subscription.updated'),
        data: { object: { note: 'braces {inside} "quoted" \\\\ string' } },
      },
      null,
      2,
    )

    parser.push('Ready! You are using Stripe API Version [2025-09-30.clover].\n')
    parser.push(`${singleLine}\n`)
    parser.push(multiLine.slice(0, 35))
    parser.push(multiLine.slice(35))
    parser.push('\n')
    parser.flush()

    expect(malformed).toEqual([])
    expect(events.map(event => event.id)).toEqual(['evt_single', 'evt_multi'])
  })

  it('reports malformed or non-event JSON objects without halting subsequent events', () => {
    const events: LocalStripeEvent[] = []
    const malformed: string[] = []
    const parser = createStripeEventStreamParser({
      onEvent: event => events.push(event),
      onMalformed: raw => malformed.push(raw),
    })

    const valid = JSON.stringify(createFakeStripeEvent('evt_after_bad', 'invoice.paid'))
    parser.push('{"not":"an event"}\n{broken json}\n')
    parser.push(`${valid}\n`)
    parser.flush()

    expect(malformed).toHaveLength(2)
    expect(events.map(event => event.id)).toEqual(['evt_after_bad'])
  })
})

describe('createStripeEventStreamParser stray braces', () => {
  it('drops an unterminated object instead of swallowing the events that follow', () => {
    const events: LocalStripeEvent[] = []
    const malformed: string[] = []
    const parser = createStripeEventStreamParser({
      onEvent: event => events.push(event),
      onMalformed: raw => malformed.push(raw),
    })

    const compact = JSON.stringify(createFakeStripeEvent('evt_compact', 'invoice.paid'))
    const pretty = JSON.stringify(createFakeStripeEvent('evt_pretty', 'invoice.paid'), null, 2)
    parser.push(`{ stray brace from a status line\n${compact}\n${pretty}\n`)
    parser.flush()

    expect(malformed).toEqual(['{ stray brace from a status line\n'])
    expect(events.map(event => event.id)).toEqual(['evt_compact', 'evt_pretty'])
  })
})

describe('stripeListenExtraArgs', () => {
  it('drops the separator pnpm forwards and keeps real flags', () => {
    expect(stripeListenExtraArgs(['--', '--events', 'invoice.paid'])).toEqual([
      '--events',
      'invoice.paid',
    ])
    expect(stripeListenExtraArgs(['--events', 'invoice.paid'])).toEqual([
      '--events',
      'invoice.paid',
    ])
    expect(stripeListenExtraArgs([])).toEqual([])
  })
})

describe('runStripeListener', () => {
  const localEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/voucha',
    STRIPE_SECRET_KEY: 'sk_test_local',
  }

  it('spawns stripe listen with JSON format and dispatches events sequentially to ingest', async () => {
    const { child, stdout } = createFakeChildProcess()
    const spawnMock = vi.fn<SpawnStripeProcess>(() => child)
    const ingestOrder: string[] = []
    const ingestMock = vi.fn<IngestStripeEventFn>(async event => {
      ingestOrder.push(event.id)
      return {
        id: `rec_${event.id}`,
        stripe_event_id: event.id,
        status: 'received',
        is_new: event.id === 'evt_1',
      } as Awaited<ReturnType<IngestStripeEventFn>>
    })
    const logs: string[] = []
    const errors: unknown[] = []

    const handle = runStripeListener({
      env: localEnv,
      extraArgs: ['--events', 'invoice.paid'],
      spawn: spawnMock,
      ingest: ingestMock,
      log: line => logs.push(line),
      logError: (...args) => errors.push(args),
    })

    expect(spawnMock).toHaveBeenCalledWith(
      'stripe',
      [...STRIPE_LISTEN_ARGS, '--events', 'invoice.paid'],
      { env: { ...localEnv, STRIPE_API_KEY: 'sk_test_local' }, stdio: ['ignore', 'pipe', 'pipe'] },
    )

    stdout.write(`${JSON.stringify(createFakeStripeEvent('evt_1', 'invoice.paid'))}\n`)
    stdout.write(`${JSON.stringify(createFakeStripeEvent('evt_2', 'invoice.paid'))}\n`)
    stdout.end()
    child.emit('close', 0, null)

    await expect(handle.done).resolves.toBe(0)
    expect(errors).toEqual([])
    expect(ingestOrder).toEqual(['evt_1', 'evt_2'])
    expect(logs).toEqual([
      '[stripe:listen] ingested invoice.paid (evt_1) -> record=rec_evt_1 status=received',
      '[stripe:listen] duplicate invoice.paid (evt_2) -> record=rec_evt_2 status=received',
    ])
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
    const errors: unknown[] = []
    const base = {
      env: localEnv,
      spawn: spawnMock,
      ingest: ingestMock,
      log: () => {},
      logError: (...args: unknown[]) => errors.push(args),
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
    expect((errors[0] as unknown[])[0]).toContain('skipping live-mode event')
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
    const { child, stdout, killCalls } = createFakeChildProcess()
    let releaseSecond!: () => void
    const secondPending = new Promise<void>(resolve => {
      releaseSecond = resolve
    })
    const errors: unknown[] = []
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
      logError: (...args) => errors.push(args),
    })

    stdout.write(`${JSON.stringify(createFakeStripeEvent('evt_fail', 'invoice.paid'))}\n`)
    stdout.write(`${JSON.stringify(createFakeStripeEvent('evt_ok', 'invoice.paid'))}\n`)

    const stopPromise = handle.stop()
    expect(killCalls).toEqual(['SIGINT'])
    child.emit('close', 0, null)

    const settled: string[] = []
    void stopPromise.then(() => settled.push('stopped'))
    void handle.done.then(() => settled.push('done'))
    // Let every already-queued microtask run: a close handler that skipped the ingest queue
    // would have settled both promises by now.
    await new Promise(resolve => setImmediate(resolve))
    expect(settled).toEqual([])

    releaseSecond()
    await stopPromise
    expect(ingestMock).toHaveBeenCalledTimes(2)
    await expect(handle.done).resolves.toBe(0)
    expect(errors).toHaveLength(1)
    expect((errors[0] as unknown[])[0]).toContain('stripe events resend evt_fail')
  })
})
