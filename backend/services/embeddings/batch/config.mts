import {
  MAX_BATCH_INPUT_BYTES,
  MAX_BATCH_RECORDS,
  minimumImageBatchSizeMB,
} from './input-size-limits.mts'
import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const MIN_GEMINI_BATCH_STALE_HOURS = 96

export type RateLimitConfig = {
  MAX_INFLIGHT_JOBS: number
  MAX_REQUESTS_PER_HOUR: number
  MAX_REQUESTS_PER_BATCH: number
  MAX_BATCH_SIZE_MB: number
  MAX_INFLIGHT_SIZE_MB: number
  MIN_RECORDS_PER_JOB: number
}

const DEFAULTS = {
  batch_listing_page_size: 100,
  max_inflight_jobs: 100,
  max_requests_per_hour: 100000,
  max_requests_per_file: 100000,
  // Stored in GB; converted to MB in getRateLimitConfig()
  max_file_size_gb: 1,
  max_job_size_gb: 100,
  min_records_per_job: 1,
  cursor_batch_size: 1000,
  image_cursor_batch_size: 100,
  max_scan_rows_per_run: 100000,
  max_image_scan_rows_per_run: 100,
  backlog_threshold: 1000,
  // Vertex can queue work for 72 hours; finish or cancel before seven-day GCS expiry.
  stale_ttl_hours: 144,
  ingestion_backoff_attempt_cap: 8,
  ingestion_backoff_max_hours: 168,
  creation_retry_delay_ms: 60000,
  creation_lease_retry_delay_ms: 500,
  creation_lease_renewal_interval_ms: 10_000,
  reconciliation_page_size: 100,
  bloom_population_batch_size: 1000,
}

export const GEMINI_BATCH_MAX_VALUES: Record<keyof typeof DEFAULTS, number> = {
  batch_listing_page_size: 1000,
  max_inflight_jobs: 10_000,
  max_requests_per_hour: 100_000_000,
  max_requests_per_file: 1_000_000,
  max_file_size_gb: 1,
  max_job_size_gb: 1_000,
  min_records_per_job: MAX_BATCH_RECORDS,
  cursor_batch_size: 5000,
  image_cursor_batch_size: 5000,
  max_scan_rows_per_run: 1_000_000,
  max_image_scan_rows_per_run: 1000,
  backlog_threshold: 10_000_000,
  stale_ttl_hours: 144,
  ingestion_backoff_attempt_cap: 16,
  ingestion_backoff_max_hours: 168,
  creation_retry_delay_ms: 3600000,
  creation_lease_retry_delay_ms: 2000,
  creation_lease_renewal_interval_ms: 60_000,
  reconciliation_page_size: 1000,
  bloom_population_batch_size: 10000,
}

export const geminiEmbeddingsBatchConfig = new DynamicConfig({
  key: 'gemini-embeddings-batch-config',
  fieldTypes: {
    batch_listing_page_size: 'number',
    max_inflight_jobs: 'number',
    max_requests_per_hour: 'number',
    max_requests_per_file: 'number',
    max_file_size_gb: 'number',
    max_job_size_gb: 'number',
    min_records_per_job: 'number',
    cursor_batch_size: 'number',
    image_cursor_batch_size: 'number',
    max_scan_rows_per_run: 'number',
    max_image_scan_rows_per_run: 'number',
    backlog_threshold: 'number',
    stale_ttl_hours: 'number',
    ingestion_backoff_attempt_cap: 'number',
    ingestion_backoff_max_hours: 'number',
    creation_retry_delay_ms: 'number',
    creation_lease_retry_delay_ms: 'number',
    creation_lease_renewal_interval_ms: 'number',
    reconciliation_page_size: 'number',
    bloom_population_batch_size: 'number',
  },
  defaultFields: DEFAULTS,
})

function positiveInteger(field: keyof typeof DEFAULTS): number {
  return getBoundedPositiveIntegerField(geminiEmbeddingsBatchConfig, field, {
    defaultValue: DEFAULTS[field],
    maxValue: GEMINI_BATCH_MAX_VALUES[field],
  })
}

export function getRateLimitConfig(): RateLimitConfig {
  return {
    MAX_INFLIGHT_JOBS: positiveInteger('max_inflight_jobs'),
    MAX_REQUESTS_PER_HOUR: positiveInteger('max_requests_per_hour'),
    MAX_REQUESTS_PER_BATCH: Math.min(MAX_BATCH_RECORDS, positiveInteger('max_requests_per_file')),
    MAX_BATCH_SIZE_MB: Math.min(
      MAX_BATCH_INPUT_BYTES / 1024 / 1024,
      positiveInteger('max_file_size_gb') * 1024,
    ),
    MAX_INFLIGHT_SIZE_MB: positiveInteger('max_job_size_gb') * 1024,
    MIN_RECORDS_PER_JOB: positiveInteger('min_records_per_job'),
  }
}

export function getBacklogThreshold(): number {
  return positiveInteger('backlog_threshold')
}

export function getStaleTtlHours(): number {
  return Math.max(MIN_GEMINI_BATCH_STALE_HOURS, positiveInteger('stale_ttl_hours'))
}

export function getIngestionBackoffLimits() {
  return {
    attempts: positiveInteger('ingestion_backoff_attempt_cap'),
    hours: positiveInteger('ingestion_backoff_max_hours'),
  }
}

export function getPendingEmbeddingScanLimits(images = false) {
  const textMaxRows = positiveInteger('max_scan_rows_per_run')
  const imageMaxRows = Math.min(textMaxRows, positiveInteger('max_image_scan_rows_per_run'))
  const maxRows = images ? imageMaxRows : textMaxRows
  const minimum = positiveInteger('min_records_per_job')
  if (
    minimum > positiveInteger('max_requests_per_file') ||
    minimum > positiveInteger('max_requests_per_hour')
  )
    throw new RangeError(
      'Embedding minimum records must fit the per-file and hourly request ceilings',
    )
  if (textMaxRows < minimum || imageMaxRows < minimum)
    throw new RangeError('Embedding scan budget must cover the minimum records per job')
  for (const field of ['max_file_size_gb', 'max_job_size_gb'] as const) {
    if (positiveInteger(field) * 1024 < minimumImageBatchSizeMB(minimum))
      throw new RangeError(`${field} must cover the minimum image records`)
  }
  return {
    batchSize: positiveInteger(images ? 'image_cursor_batch_size' : 'cursor_batch_size'),
    maxRows,
  }
}

export function getEmbeddingCreationRetryDelayMs(): number {
  return positiveInteger('creation_retry_delay_ms')
}

export function getEmbeddingCreationLeaseRetryDelayMs(): number {
  return positiveInteger('creation_lease_retry_delay_ms')
}

export function getEmbeddingCreationLeaseRenewalIntervalMs(): number {
  return Math.max(100, positiveInteger('creation_lease_renewal_interval_ms'))
}

export function getEmbeddingReconciliationPageSize(): number {
  return positiveInteger('reconciliation_page_size')
}

export function getEmbeddingBloomPopulationBatchSize(): number {
  return positiveInteger('bloom_population_batch_size')
}

export function getBatchListingPageSize(): number {
  return positiveInteger('batch_listing_page_size')
}
