import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { ingestStripeEvent } from '@services/stripe/events'
import { prepareStripeListen } from './env.mts'
import { createStripeEventStreamParser, type LocalStripeEvent } from './parser.mts'

export type IngestStripeEventFn = typeof ingestStripeEvent
export type IngestStripeEventResult = Awaited<ReturnType<IngestStripeEventFn>>

const STOP_SIGTERM_TIMEOUT_MS = 2_000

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
  const launch = prepareStripeListen(options.env, options.extraArgs ?? [])
  const child = options.spawn('stripe', launch.args, {
    env: launch.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const stderr = options.stderr
  if (child.stderr && stderr) {
    const lines = createInterface({ input: child.stderr, crlfDelay: Infinity })
    lines.on('line', line => {
      stderr.write(`${line.replace(/\bwhsec_[A-Za-z0-9_-]+/g, '[redacted]')}\n`)
    })
  }

  let ingestQueue = Promise.resolve()
  let stopping = false
  let closed = false

  async function processEventSafely(event: LocalStripeEvent): Promise<void> {
    if (event.livemode) {
      options.logError(
        `[stripe:listen] skipping live-mode event ${event.type} (${event.id}); only sandbox events are stored locally`,
      )
      return
    }
    try {
      await dispatchStripeEvent(event, options.ingest, options.log)
    } catch (err) {
      options.logError(
        '[stripe:listen] Failed to ingest Stripe event. To replay, replace EVENT_ID and run STRIPE_API_KEY="${STRIPE_SECRET_KEY:?Load your sandbox key}" stripe events resend EVENT_ID',
        { eventId: event.id, eventType: event.type, err },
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
