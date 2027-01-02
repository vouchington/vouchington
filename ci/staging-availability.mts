// Sends a steady, signed-out, read-only load to staging and counts every request that fails, so a
// deploy that replaces the API can be checked for dropped requests.
// docs/operations/cloudflare-worker-staging-auth.md says how to run it and what it cannot see.
import { randomBytes } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import {
  formatProblem,
  FAILURE_LIST_LIMIT,
  formatReport,
  type Sample,
} from './staging-availability-report.mts'

const ORIGIN = new URL('https://staging.voucha.ai')
export const DURATION_MINUTES = ['2', '5', '8']
export const REQUEST_INTERVAL_MS = 200
const REQUEST_TIMEOUT_MS = 10_000
// Five requests a second that all run to the timeout leave 50 in flight.
const MAX_IN_FLIGHT = 60

// A slug that has never existed misses every cache, so the request reaches the API each time.
// The two page routes make the web server call the API over ECS Service Connect.
const ROUTES = {
  'topic-page': { path: (slug: string) => `/topic/${slug}`, status: 404, accept: 'text/html' },
  'community-page': {
    path: (slug: string) => `/communities/${slug}`,
    status: 404,
    accept: 'text/html',
  },
  'topic-api': {
    path: (slug: string) => `/api/v1/topics/${slug}`,
    status: 404,
    accept: 'application/json',
  },
  'community-api': {
    path: (slug: string) => `/api/v1/communities/${slug}`,
    status: 404,
    accept: 'application/json',
  },
  ping: { path: () => '/infra/ping', status: 200, accept: 'text/plain' },
}
type RouteName = keyof typeof ROUTES

// One request per slot, five slots a second. Each API route limit (180 a minute for one address)
// is shared by a page and its direct read: topics get 120 a minute and communities 90.
const CYCLE: RouteName[] = [
  'topic-page',
  'community-page',
  'ping',
  'topic-page',
  'topic-api',
  'ping',
  'community-page',
  'community-api',
  'topic-page',
  'ping',
]

// isbot must not match this, or the edge treats the probe as an unknown crawler.
const USER_AGENT = 'Mozilla/5.0 VouchaStagingAvailability/1.0'

type Options = {
  gate: string | undefined
  durationMinutes: string | undefined
  send?: typeof fetch
  log?: (line: string) => void
}

// The global timer, so that tests can move the clock.
const delay = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms)
  })

export async function measureAvailability({
  gate,
  durationMinutes,
  send = fetch,
  log = console.log,
}: Options): Promise<{ passed: boolean; report: string }> {
  if (!gate) throw new Error('STAGING_PROBE_BASIC_AUTH_CREDENTIALS is required')
  if (!durationMinutes || !DURATION_MINUTES.includes(durationMinutes))
    throw new Error(`DURATION_MINUTES must be one of ${DURATION_MINUTES.join(', ')}`)

  const authorization = `Basic ${Buffer.from(gate).toString('base64')}`
  const run = randomBytes(5).toString('hex')
  const total = (Number(durationMinutes) * 60_000) / REQUEST_INTERVAL_MS
  const samples: Sample[] = []
  let inFlight = 0
  let logged = 0

  const record = (route: RouteName, startedAt: number, kind?: string, invalid = false) => {
    const durationMs = Date.now() - startedAt
    const problem = kind ? { startedAt, route, kind, durationMs, invalid } : undefined
    samples.push({ route, durationMs, problem })
    // Logged as it happens, so a cancelled or timed-out job still shows what failed.
    if (problem && logged++ < FAILURE_LIST_LIMIT) log(formatProblem(problem))
  }

  const request = async (route: RouteName, index: number) => {
    const startedAt = Date.now()
    if (inFlight >= MAX_IN_FLIGHT) return record(route, startedAt, 'not-sent')
    inFlight++
    const { path, status, accept } = ROUTES[route]
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const response = await send(new URL(path(`availability-${run}-${index}`), ORIGIN), {
        headers: { accept, authorization, 'user-agent': USER_AGENT },
        redirect: 'manual',
        signal: controller.signal,
      })
      // A connection cut while the body streams is a failed request too.
      await response.arrayBuffer()
      if (response.status === 401 || response.status === 429)
        record(route, startedAt, `status ${response.status}`, true)
      else
        record(
          route,
          startedAt,
          response.status === status ? undefined : `status ${response.status}`,
        )
    } catch {
      // Never print network exceptions: their text can carry request details.
      record(route, startedAt, controller.signal.aborted ? 'timeout' : 'network')
    } finally {
      clearTimeout(timer)
      inFlight--
    }
  }

  log(`Sending ${total} requests to ${ORIGIN.origin} from ${new Date().toISOString()}`)
  // Open loop: each send has its own timer, whether or not earlier requests have answered.
  await Promise.all(
    Array.from({ length: total }, async (_, index) => {
      await delay(index * REQUEST_INTERVAL_MS)
      await request(CYCLE[index % CYCLE.length]!, index)
    }),
  )
  log(`Finished at ${new Date().toISOString()}`)

  return {
    passed: samples.every(sample => !sample.problem),
    report: formatReport(Object.keys(ROUTES) as RouteName[], samples),
  }
}

if (import.meta.main) {
  try {
    const { passed, report } = await measureAvailability({
      gate: process.env.STAGING_PROBE_BASIC_AUTH_CREDENTIALS,
      durationMinutes: process.env.DURATION_MINUTES,
    })
    console.log(report)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report)
    if (!passed) process.exitCode = 1
  } catch {
    console.error('Staging availability probe could not run. Check its credential and duration.')
    process.exitCode = 1
  }
}
