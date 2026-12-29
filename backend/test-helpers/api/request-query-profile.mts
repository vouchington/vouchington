import { captureScopedTestQueries } from '../query-capture.mts'
import { observePostgresReadRoutingForTest } from '../postgres-read-routing.mts'
import { readFileSync } from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import { validate as isUuid } from 'uuid'
import type http from 'node:http'
import {
  findUnbaselinedRepeats,
  formatUnbaselinedRepeats,
  formatRequestProfileLine,
  parseRepeatBaseline,
} from 'vouchington-tooling/request-query-profile'
import {
  budgetAnnotations,
  createRequestQueryProfile,
  type RequestQueryProfile,
} from '../query-profiles.mts'
import { resolveRequestProfileRoute, type RouteMatcher } from '../request-query-profile-route.mts'
import { recordRequestQueryProfileViolation } from './request-query-profile-violations.mts'

// State lives on globalThis because `vi.resetModules()` re-evaluates this module for server.mts.
type RequestScope = { route: string; inboxRequestId?: string }
const SCOPES_KEY = Symbol.for('voucha.apiTestRequestScopes')
const scopesGlobal = globalThis as typeof globalThis & {
  [SCOPES_KEY]?: AsyncLocalStorage<RequestScope>
}
scopesGlobal[SCOPES_KEY] ??= new AsyncLocalStorage<RequestScope>()
const requestScopes = scopesGlobal[SCOPES_KEY]

// HTTP crosses async contexts. Correlate the client with the server's finish snapshot.
type Measurement = { route: string; statements: number; annotations: string[] }
type Observer = {
  routing?: Awaited<ReturnType<typeof observePostgresReadRoutingForTest>>
  result?: Measurement
  authentication?: Promise<number>
  issued?: string[]
}
const observers = new Map<string, Observer>()

const BASELINE = parseRepeatBaseline(
  JSON.parse(
    readFileSync(new URL('./request-query-profile-baseline.json', import.meta.url), 'utf8'),
  ),
)

/** The registered route identity when one matches; unknown paths remain exact. */
export function requestProfileRoute(req: http.IncomingMessage, matcher: RouteMatcher): string {
  const path = (req.url ?? '/').split('?')[0] ?? '/'
  return resolveRequestProfileRoute(matcher, `${req.method ?? 'GET'} ${path}`)
}

/**
 * Runs `handle` inside a per-request PostgreSQL profile scope. When the response finishes or closes it writes
 * one `[pg-request-profile]` stderr line when diagnostics are enabled, and records a violation for every repeated annotation
 * missing from `request-query-profile-baseline.json`; the setup file fails the running test with
 * it. Never throws into the request. Queries that complete after the response is flushed are not
 * attributed.
 */
export function profileRequestQueries<Result>(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  handle: () => Result,
  matcher: RouteMatcher,
): Result {
  const profile = createRequestQueryProfile()
  const route = requestProfileRoute(req, matcher)
  const id = req.headers['x-test-profile']
  const observer = typeof id === 'string' ? observers.get(id) : undefined
  const annotations: string[] = []
  let finalized = false
  const finalize = () => {
    if (finalized) return
    finalized = true
    if (observer)
      observer.result = {
        route,
        statements: profile.summarize().totalQueries,
        annotations: [...annotations],
      }
    reportRequestQueryProfile(route, profile)
  }
  res.once('finish', finalize)
  res.once('close', finalize)
  const requestId = req.headers['x-request-id']
  const inboxRequestId =
    route === 'POST /ap/inbox' && typeof requestId === 'string' && isUuid(requestId)
      ? requestId
      : undefined
  return requestScopes.run({ route, inboxRequestId }, () =>
    observer ? budgetAnnotations.run(annotations, () => profile.run(handle)) : profile.run(handle),
  )
}

/** Actual test-server ingress identity for the exempt federation route, never client-side ALS. */
export function getActivityPubInboxTestRequestId(): string | undefined {
  return requestScopes.getStore()?.inboxRequestId
}

function reportRequestQueryProfile(route: string, profile: RequestQueryProfile): void {
  try {
    const summary = profile.summarize()
    const unbaselined = findUnbaselinedRepeats(route, summary.repeats, BASELINE)
    if (unbaselined.length > 0) {
      recordRequestQueryProfileViolation(
        formatUnbaselinedRepeats(route, unbaselined, {
          baselineFile: 'backend/test-helpers/api/request-query-profile-baseline.json',
        }),
      )
    }
    if (
      process.env.VITEST_DIAGNOSTICS === '1' ||
      process.env.REQUEST_QUERY_PROFILE_DIAGNOSTICS === '1'
    ) {
      const line = formatRequestProfileLine(route, summary, { all: true })
      if (line) process.stderr.write(line)
    }
  } catch {
    // Profiling must never affect a request.
  }
}

/**
 * Profiles one tool call of a multi-call MCP JSON-RPC request as if it were a separate request:
 * independent calls own their results, errors and client retries, so a query repeated across
 * calls is not a repeat. A repeat inside the call still fails. Outside a profiled request it
 * runs `run` unchanged.
 */
export async function profileMcpToolCall<Result>(
  toolName: string,
  run: () => Promise<Result>,
): Promise<Result> {
  const scope = requestScopes.getStore()
  if (!scope) return run()
  const profile = createRequestQueryProfile()
  try {
    return await budgetAnnotations.exit(() => profile.run(run))
  } finally {
    reportRequestQueryProfile(`${scope.route} tools/call ${toolName}`, profile)
  }
}

// Only the test server can capture the SQL for a client-side Supertest call.
// Keep the request profile as the source of the total, including repeat checks.
export async function profileApiTestRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  handle: () => Promise<void>,
  matcher: RouteMatcher,
) {
  const id = req.headers['x-test-profile']
  const observer = typeof id === 'string' ? observers.get(id) : undefined
  if (!observer) return profileRequestQueries(req, res, handle, matcher)
  observer.authentication = captureScopedTestQueries(async () => {
    const finished = Promise.withResolvers<void>()
    res.once('finish', finished.resolve)
    res.once('close', finished.resolve)
    // Supertest's client and server do not share an async context. Observe checkouts in the handler.
    const run = () => profileRequestQueries(req, res, handle, matcher)
    await (observer.routing ? observer.routing.run(run) : run())
    await finished.promise
  }).then(queries => {
    observer.issued = queries.map(query => query.text)
    // Only the leading session checks belong to authentication. A second
    // user read by the handler still consumes its route budget.
    const [session, actor] = queries
    if (!session?.text.includes('/* isDurablyRevoked */')) return 0
    return actor?.text.includes('/* getPrivateUserByAny */') ? 2 : 1
  })
  await observer.authentication
}

export async function measureRequest(
  send: (id: string) => Promise<unknown>,
  observeRouting = false,
) {
  const id = crypto.randomUUID()
  const routing = observeRouting ? await observePostgresReadRoutingForTest() : undefined
  const observer: Observer = { routing }
  observers.set(id, observer)
  try {
    await send(id)
    if (!observer.result || !observer.authentication)
      throw new Error('Missing request query profile')
    const authentication = await observer.authentication
    return {
      ...observer.result,
      primary: routing?.primaryAcquisitions(),
      replica: routing?.replicaAcquisitions(),
      authentication,
      // Every statement the request sent, authentication included. `statements` and `annotations`
      // count only those that completed before the response; this list also holds un-awaited ones.
      issued: observer.issued!,
      statements: observer.result.statements - authentication,
      annotations: observer.result.annotations.slice(authentication),
    }
  } finally {
    observers.delete(id)
    await routing?.close()
  }
}
