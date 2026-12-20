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
const observers = new Map<string, (result: Measurement) => void>()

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
    observer?.({
      route,
      statements: profile.summarize().totalQueries,
      annotations: [...annotations],
    })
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

export async function measureRequest(send: (id: string) => Promise<unknown>) {
  const id = crypto.randomUUID()
  let result: Measurement | undefined
  observers.set(id, measurement => {
    result = measurement
  })
  try {
    await send(id)
    if (!result) throw new Error('Missing request query profile')
    return result
  } finally {
    observers.delete(id)
  }
}

export function assertStatementBudget(result: Measurement, budget: number) {
  const { route, statements, annotations } = result
  if (statements === budget && annotations.length === statements) return
  const action = statements < budget ? 'Regenerate the budget. ' : ''
  throw new Error(
    `${route} expected ${budget} statements, counted ${statements}. ${action}Annotations (${annotations.length}): ${annotations.join(', ') || '(none)'}`,
  )
}
