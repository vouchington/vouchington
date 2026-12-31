import { AsyncLocalStorage } from 'node:async_hooks'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { addRequestQueryTiming, type RequestQueryStats } from './request-query-stats.mts'

type HttpListener<Result> = (request: IncomingMessage, response: ServerResponse) => Result

/**
 * Per-request store for the acting user and committed user-agent string IDs.
 * Communities, posts, topics, URLs, and target users stay out of this store.
 */
export type RequestContextStore = {
  currentUser?: unknown
  userAgentStringIds?: Map<string, string>
  queryStats?: RequestQueryStats
}

const requestContext = new AsyncLocalStorage<RequestContextStore>()
const requestContextIdentities = new WeakMap<RequestContextStore, object>()

/** Stable identity for request-local memos. Absent outside a request. */
export function getRequestContextIdentity(): object | undefined {
  const store = requestContext.getStore()
  if (!store) return undefined
  const existing = requestContextIdentities.get(store)
  if (existing) return existing
  const identity = {}
  requestContextIdentities.set(store, identity)
  return identity
}

export function createRequestContextListener<Result>(
  listener: HttpListener<Result>,
): HttpListener<Result> {
  return (request, response) => requestContext.run({}, () => listener(request, response))
}

/**
 * Runs `fn` inside an empty request store. Workers and scripts stay outside it. A store nested in a
 * request (an MCP tool call) still counts its queries towards that request.
 */
export function runWithRequestContext<T>(fn: () => T): T {
  return requestContext.run({ queryStats: requestContext.getStore()?.queryStats }, fn)
}

/** Starts collecting this request's query timing. Absent outside a request. */
export function startRequestQueryStats(): RequestQueryStats | undefined {
  const store = requestContext.getStore()
  if (!store) return undefined
  store.queryStats = new Map()
  return store.queryStats
}

export function recordRequestQueryTiming(annotation: string | null, durationMs: number): void {
  const stats = requestContext.getStore()?.queryStats
  if (stats) addRequestQueryTiming(stats, annotation, durationMs)
}

export function hasRequestContext(): boolean {
  return requestContext.getStore() !== undefined
}

/**
 * The acting user loaded for this request.
 * `undefined` means there is no request store, or this request has not loaded the actor yet.
 */
export function getRequestCurrentUser(): unknown {
  const store = requestContext.getStore()
  if (!store || !Object.hasOwn(store, 'currentUser')) return undefined
  return store.currentUser
}

export function setRequestCurrentUser(currentUser: unknown): void {
  const store = requestContext.getStore()
  if (!store) return
  store.currentUser = currentUser
}

/** Drops the memo for this user so the next read sees a later write in the same request. */
export function clearRequestCurrentUser(userId: string): void {
  const store = requestContext.getStore()
  if (!store || !Object.hasOwn(store, 'currentUser')) return
  if ((store.currentUser as { id?: string } | null)?.id !== userId) return
  store.currentUser = undefined
}

/** Returns only a committed ID previously resolved for this normalized agent in this request. */
export function getRequestUserAgentStringId(normalizedUserAgent: string): string | undefined {
  return requestContext.getStore()?.userAgentStringIds?.get(normalizedUserAgent)
}

export function setRequestUserAgentStringId(normalizedUserAgent: string, id: string): void {
  const store = requestContext.getStore()
  if (!store) return
  store.userAgentStringIds ??= new Map()
  store.userAgentStringIds.set(normalizedUserAgent, id)
}
