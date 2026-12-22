import onError from '@modules/on-error'
import { setValkeyErrorHandler, valkeyEvents } from 'valkyries'

type AnalyticsModule = typeof import('@data-stores/analytics')
type ValkeyAnalyticsLoader = () => Promise<AnalyticsModule>
type CacheCallMetric = {
  batch: boolean
  bloomMisses: number
  cacheName: string
  durationMs: number
  hits: number
  misses: number
}
type CacheCallMetricBridge = (metric: CacheCallMetric) => Promise<void>

interface ValkeyAppIntegrationState {
  analyticsPromise: Promise<AnalyticsModule | null> | null
  bridge?: CacheCallMetricBridge
  loadAnalytics: ValkeyAnalyticsLoader
}

const valkeyAppIntegrationStateKey = Symbol.for('voucha.valkey.app-integration')
const valkeyCacheMetricBridgeKey = Symbol.for('voucha.valkey.cache-metric-bridge')
const globalState = globalThis as Record<symbol, ValkeyAppIntegrationState | undefined>

function loadDefaultAnalytics(): Promise<AnalyticsModule> {
  return import('@data-stores/analytics')
}

function getValkeyAppIntegrationState(): ValkeyAppIntegrationState {
  globalState[valkeyAppIntegrationStateKey] ??= {
    analyticsPromise: null,
    loadAnalytics: loadDefaultAnalytics,
  }
  return globalState[valkeyAppIntegrationStateKey]
}

function initializeValkeyAppIntegration(): void {
  const state = getValkeyAppIntegrationState()

  setValkeyErrorHandler(error => {
    try {
      onError(error)
    } catch {
      // A reporting failure must never reject an already committed Valkey write.
    }
  })

  state.bridge ??= emitValkeyCacheCallMetric
  markValkeyCacheMetricBridge(state.bridge)
  for (const listener of valkeyEvents.listeners('cache:call')) {
    if (isValkeyCacheMetricBridge(listener)) valkeyEvents.off('cache:call', listener)
  }
  valkeyEvents.on('cache:call', state.bridge)
}

function markValkeyCacheMetricBridge(bridge: CacheCallMetricBridge): CacheCallMetricBridge {
  const taggedBridge = bridge as unknown as Record<symbol, true>
  taggedBridge[valkeyCacheMetricBridgeKey] = true
  return bridge
}

function isValkeyCacheMetricBridge(
  listener: (...args: never[]) => unknown,
): listener is CacheCallMetricBridge {
  return (
    (listener as unknown as Record<symbol, true | undefined>)[valkeyCacheMetricBridgeKey] === true
  )
}

function emitValkeyCacheCallMetric(metric: CacheCallMetric): Promise<void> {
  const state = getValkeyAppIntegrationState()
  const now = new Date()
  state.analyticsPromise ??= state.loadAnalytics().catch((err: unknown) => {
    onError(err instanceof Error ? err : new Error(String(err), { cause: err }))
    return null
  })
  const completion = state.analyticsPromise
    .then(analytics => {
      if (!analytics) return undefined
      return analytics.emit('valkey_cache_calls', {
        event_id: crypto.randomUUID(),
        event_time: now,
        event_date: now.toISOString().slice(0, 10),
        env: process.env.NODE_ENV ?? 'development',
        cache_name: metric.cacheName,
        batch: metric.batch,
        hits: metric.hits,
        misses: metric.misses,
        bloom_misses: metric.bloomMisses,
        duration_ms: metric.durationMs,
      })
    })
    .catch(onError)
  // EventEmitter ignores returned promises; retain a rejection handler if error reporting throws.
  void completion.catch(ignoreMetricReportingFailure)
  return completion
}

function ignoreMetricReportingFailure(): void {
  // onError already attempted reporting; EventEmitter has no promise consumer to notify.
}

initializeValkeyAppIntegration()
