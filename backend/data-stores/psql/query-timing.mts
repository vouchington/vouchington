import type { QueryTimingInput } from '@vouchington/postgres'
import {
  createQueryTimingRecorder,
  parseQueryTimingSampleRate,
} from '@vouchington/postgres/query-telemetry'
import { getDeployEnvironment } from '@vouchington/utils/deploy-environment'
import { emitAnalytics } from './analytics-emit.mts'

// A small sample keeps staging's analytics volume down.
const STAGING_SAMPLE_RATE = 0.01

export const recordQueryTiming: (input: QueryTimingInput) => void = createQueryTimingRecorder({
  enabled: () => {
    const backend = process.env.ANALYTICS_BACKEND
    return Boolean(backend && backend !== 'disabled')
  },
  sampleRate: () =>
    getDeployEnvironment() === 'staging'
      ? STAGING_SAMPLE_RATE
      : parseQueryTimingSampleRate(process.env.PG_QUERY_TIMING_SAMPLE),
  random: () => Math.random(),
  emit: record => emitAnalytics('pg_query_timing', record),
})
