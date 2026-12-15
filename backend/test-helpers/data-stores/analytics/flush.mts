import { flush } from '@data-stores/analytics/backend-local'

// The shared test server and its callbacks can survive vi.resetModules(). Capture
// each module's flush when the server or usage helper loads in this Vitest fork.
const state = globalThis as typeof globalThis & {
  vouchaTestAnalyticsFlushes?: Set<typeof flush>
}
state.vouchaTestAnalyticsFlushes ??= new Set()
const flushes = state.vouchaTestAnalyticsFlushes
flushes.add(flush)

export async function flushTestAnalytics(): Promise<void> {
  const results = await Promise.allSettled(Array.from(flushes, drain => drain()))
  const failure = results.find(result => result.status === 'rejected')
  if (failure) throw failure.reason
}
