import type { ChildProcess, SpawnOptions } from 'node:child_process'
import type { ingestStripeEvent } from '@services/stripe/events'
import { isLocalPostgresUrl } from '../local-database-url.mts'
import { createStripeEventStreamParser, type LocalStripeEvent } from './parser.mts'

export type IngestStripeEventFn = typeof ingestStripeEvent
export type IngestStripeEventResult = Awaited<ReturnType<IngestStripeEventFn>>

export const STRIPE_LISTEN_ARGS = ['listen', '--format', 'JSON', '--color', 'off'] as const

/**
 * `pnpm run stripe:listen -- --events x` forwards the literal `--` to the script, which the Stripe
 * CLI would read as the end of its flags, so one leading separator is dropped.
 */
export function stripeListenExtraArgs(argv: readonly string[]): string[] {
  return argv[0] === '--' ? argv.slice(1) : [...argv]
}

const STOP_SIGTERM_TIMEOUT_MS = 2_000

/**
 * Refuses to run when targeting staging/production or any non-local DATABASE_URL.
 */
export function assertLocalStripeListenEnv(env: NodeJS.ProcessEnv): void {
  for (const key of ['NODE_ENV', 'ENVIRONMENT'] as const) {
    const value = env[key]
    if (value === 'production' || value === 'staging') {
      throw new Error(`stripe:listen must not run when ${key}=${value}.`)
    }
  }

  const databaseUrl = env.DATABASE_URL
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set. Run: source .env')
  }

  let parsed: URL
  try {
    parsed = new URL(databaseUrl)
  } catch (err) {
    throw new Error('DATABASE_URL is not a valid URL.', { cause: err })
  }

  if (!isLocalPostgresUrl(parsed)) {
    throw new Error(
      `stripe:listen requires a local PostgreSQL DATABASE_URL (got host "${parsed.hostname}").`,
    )
  }
}

export async function dispatchStripeEvent(
  event: LocalStripeEvent,
  ingest: IngestStripeEventFn,
  log: (line: string) => void,
): Promise<IngestStripeEventResult> {
  const stored = await ingest(event)
  const disposition = stored.is_new ? 'ingested' : 'duplicate'
  log(
    `[stripe:listen] ${disposition} ${event.type} (${event.id}) -> record=${stored.id} status=${stored.status}`,
  )
  return stored
}

export type SpawnStripeProcess = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess

export interface RunStripeListenerOptions {
  env: NodeJS.ProcessEnv
  extraArgs?: readonly string[]
  spawn: SpawnStripeProcess
  ingest: IngestStripeEventFn
  log: (line: string) => void
  logError: (...args: unknown[]) => void
  stderr?: NodeJS.WritableStream
}

export interface StripeListenerHandle {
  done: Promise<number>
  stop: () => Promise<void>
}

export function runStripeListener(options: RunStripeListenerOptions): StripeListenerHandle {
  assertLocalStripeListenEnv(options.env)

  // Checkout creates sessions with STRIPE_SECRET_KEY, so the CLI must listen on that same account
  // instead of whichever account its own `stripe login` profile points at.
  const secretKey = options.env.STRIPE_SECRET_KEY
  if (!secretKey) {
    throw new Error('STRIPE_SECRET_KEY is not set. Run: source .env')
  }
  if (/^(sk|rk)_live_/.test(secretKey)) {
    throw new Error('stripe:listen requires a Stripe sandbox STRIPE_SECRET_KEY, not a live key.')
  }

  const extraArgs = options.extraArgs ?? []
  if (extraArgs.some(arg => arg === '--live' || arg.startsWith('--live='))) {
    throw new Error('stripe:listen only receives Stripe sandbox events; --live is not allowed.')
  }

  const args = [...STRIPE_LISTEN_ARGS, ...extraArgs]
  const child = options.spawn('stripe', args, {
    env: { ...options.env, STRIPE_API_KEY: secretKey },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  if (child.stderr && options.stderr) {
    child.stderr.pipe(options.stderr, { end: false })
  }

  let ingestQueue = Promise.resolve()
  let stopping = false
  let closed = false

  async function processEventSafely(event: LocalStripeEvent): Promise<void> {
    if (event.livemode !== false) {
      options.logError(
        `[stripe:listen] skipping live-mode event ${event.type} (${event.id}); only sandbox events are stored locally`,
      )
      return
    }
    try {
      await dispatchStripeEvent(event, options.ingest, options.log)
    } catch (err) {
      options.logError(
        `[stripe:listen] failed to ingest ${event.type} (${event.id}); replay with: stripe events resend ${event.id}`,
        err,
      )
    }
  }

  const parser = createStripeEventStreamParser({
    onEvent: event => {
      ingestQueue = ingestQueue.then(() => processEventSafely(event))
    },
    onMalformed: (_raw, err) => {
      options.logError('[stripe:listen] ignoring malformed event payload:', err)
    },
  })

  if (child.stdout) {
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      parser.push(chunk)
    })
  }

  const done = new Promise<number>((resolve, reject) => {
    let settled = false

    child.once('error', (err: unknown) => {
      closed = true
      if (settled) return
      settled = true
      const errno = err as NodeJS.ErrnoException
      if (errno.code === 'ENOENT') {
        reject(
          new Error(
            'Stripe CLI ("stripe") was not found on PATH. Install it (for example: brew install stripe/stripe-cli/stripe) and run "stripe login" before running pnpm run stripe:listen.',
            { cause: err },
          ),
        )
        return
      }
      reject(err instanceof Error ? err : new Error(String(err)))
    })

    child.once('close', (code, signal) => {
      closed = true
      parser.flush()
      void ingestQueue.then(() => {
        if (settled) return
        settled = true
        if (stopping) {
          resolve(0)
          return
        }
        if (typeof code === 'number') {
          resolve(code)
          return
        }
        resolve(signal ? 1 : 0)
      })
    })
  })

  let stopPromise: Promise<void> | null = null
  const stop = (): Promise<void> => {
    if (stopPromise) return stopPromise
    stopping = true
    stopPromise = (async () => {
      if (!closed) {
        child.kill('SIGINT')
        const fallbackTimer = setTimeout(() => {
          if (!closed) child.kill('SIGTERM')
        }, STOP_SIGTERM_TIMEOUT_MS)
        fallbackTimer.unref()
        try {
          await done
        } catch {
          // Startup or child spawn failure is reported to the caller awaiting `done`.
        } finally {
          clearTimeout(fallbackTimer)
        }
      } else {
        await ingestQueue
      }
    })()
    return stopPromise
  }

  return { done, stop }
}
