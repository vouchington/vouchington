import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DURATION_MINUTES,
  REQUEST_INTERVAL_MS,
  measureAvailability,
} from '../../ci/staging-availability.mts'
import { loadWorkflowInventory } from '../../ci/workflow-inventory.mts'

const GATE = 'private-user:private-password'
const TOTAL = (2 * 60_000) / REQUEST_INTERVAL_MS

const healthy = (url: URL): Response =>
  url.pathname === '/infra/ping'
    ? new Response('pong')
    : new Response('private body', { status: 404 })

// Fake timers run two minutes of traffic at once.
function probe(answer: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  vi.useFakeTimers({ now: Date.parse('2027-01-01T00:00:00.000Z') })
  const send = vi.fn<typeof fetch>(async (input, init) => answer(input as URL, init!))
  const log = vi.fn<(line: string) => void>()
  const run = async (gate: string | undefined = GATE) => {
    const result = measureAvailability({ gate, durationMinutes: '2', send, log })
    const settled = result.catch(() => {})
    await vi.runAllTimersAsync()
    await settled
    return result
  }
  return { run, send, log }
}

describe('staging availability probe', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs only by hand, on main, behind the staging probe opt-in', () => {
    const path = '.github/workflows/staging-availability.yml'
    const workflow = loadWorkflowInventory(process.cwd(), [path]).documents[path]
    expect(Object.keys(workflow?.on as object)).toEqual(['workflow_dispatch'])
    expect(workflow?.on).toMatchObject({
      workflow_dispatch: { inputs: { duration_minutes: { options: DURATION_MINUTES } } },
    })
    expect(workflow?.jobs?.staging?.if).toBe(
      "github.ref == 'refs/heads/main' && github.repository == 'vouchington/vouchington' && vars.STAGING_CACHE_PROBE_ENABLED == '1'",
    )
  })

  it('sends the credential only to staging, without cookies or followed redirects', async () => {
    const { run, send } = probe(healthy)
    await expect(run()).resolves.toMatchObject({ passed: true })
    expect(send).toHaveBeenCalledTimes(TOTAL)
    for (const [input, init] of send.mock.calls) {
      expect((input as URL).origin).toBe('https://staging.voucha.ai')
      expect(init?.redirect).toBe('manual')
      expect(new Headers(init?.headers).has('cookie')).toBe(false)
    }
    const paths = send.mock.calls.map(([input]) => (input as URL).pathname)
    const unique = paths.filter(path => path !== '/infra/ping')
    expect(new Set(unique).size).toBe(unique.length)
  })

  it('sends nothing without a credential', async () => {
    const { run, send } = probe(healthy)
    await expect(run('')).rejects.toThrow('STAGING_PROBE_BASIC_AUTH_CREDENTIALS')
    expect(send).not.toHaveBeenCalled()
  })

  it('counts unexpected statuses, cut bodies, network errors and timeouts as failed', async () => {
    let call = 0
    const { run, log } = probe((url, init) => {
      switch (call++) {
        case 0:
          return new Response('private body', { status: 500 })
        case 1:
          return new Response('private body', { status: 200 })
        case 2:
          throw new Error(`private network failure for ${GATE}`)
        case 3:
          return new Response(
            new ReadableStream({
              pull: controller => controller.error(new Error('private cut')),
            }),
            { status: 404 },
          )
        case 4:
          return new Promise((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('private abort')))
          })
        default:
          return healthy(url)
      }
    })
    const { passed, report } = await run()
    expect(passed).toBe(false)
    expect(report).toContain(`5 of ${TOTAL} requests failed`)
    for (const kind of ['topic-page status 500', 'community-page status 200', 'ping network'])
      expect(report).toContain(kind)
    expect(report).toContain('topic-page network')
    expect(report).toContain('topic-api timeout')
    const printed = [report, ...log.mock.calls.flat()].join('\n')
    expect(printed).not.toContain('private')
    expect(printed).not.toContain(Buffer.from(GATE).toString('base64'))
  })

  it('reports 401 and 429 as an invalid measurement rather than as failures', async () => {
    let call = 0
    const { run } = probe(url => {
      const status = [401, 429][call++]
      return status ? new Response(null, { status }) : healthy(url)
    })
    const { passed, report } = await run()
    expect(passed).toBe(false)
    expect(report).toContain('INVALID MEASUREMENT: 2 requests got 401 or 429; 0 failed')
  })

  it('keeps sending on schedule while an earlier request has not answered', async () => {
    const startTimes: number[] = []
    let release: (response: Response) => void
    const slow = new Promise<Response>(resolve => {
      release = resolve
    })
    const { run } = probe(url => {
      startTimes.push(Date.now())
      // Answered only after the last send, which a sender that waits would never reach.
      if (startTimes.length === TOTAL) release(new Response('', { status: 404 }))
      return startTimes.length === 1 ? slow : healthy(url)
    })
    await run()
    expect(startTimes.map(time => time - startTimes[0]!)).toEqual(
      Array.from({ length: TOTAL }, (_, index) => index * REQUEST_INTERVAL_MS),
    )
  })
})
