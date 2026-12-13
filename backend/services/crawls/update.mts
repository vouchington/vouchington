import { write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import type { UpdateCrawlOptions, CrawlBasic } from './types.mts'
import createError from 'http-errors'
import { enqueueLanguageDetection } from '@queues/content-analysis/enqueues'
import onError from '@modules/on-error'
import { embedMetadataUpdates } from './update-embed-metadata.mts'
import { crawlBasicColumns } from './columns.mts'

export const updateCrawl = async (
  crawlId: string,
  urlId: string,
  options: Omit<UpdateCrawlOptions, 'url_id' | 'created_at'> & {
    preserveFailureStampOnRateLimit?: boolean
  },
  queryOptions: QueryOptions = {},
): Promise<CrawlBasic> => {
  if (!isUUID(urlId)) {
    throw createError(422, `Invalid URL ID: ${urlId}`)
  }
  if (!isUUID(crawlId)) {
    throw createError(422, `Invalid crawl ID: ${crawlId}`)
  }

  const json = (value: unknown) => (value === undefined ? undefined : JSON.stringify(value))
  const provided = (
    [
      ['last_modified_at', options.last_modified_at],
      ['etag', options.etag],
      ['html_sha256', options.html_sha256],
      ['html_snapshot_uploaded_at', options.html_snapshot_uploaded_at],
      ['request_headers', json(options.request_headers)],
      ['response_headers', json(options.response_headers)],
      ['response_status_code', options.response_status_code],
      ['redirect_url_id', options.redirect_url_id],
      ['network_error', options.network_error],
      ['completed_at', options.completed_at],
      ['markdown', options.markdown],
      ['title', options.title],
      ['links', json(options.links)],
      ['meta_tags', json(options.meta_tags)],
      ...embedMetadataUpdates(options),
      ['embeddings_generated_at', options.embeddings_generated_at],
      ['language', options.language],
    ] satisfies [string, unknown][]
  ).filter(([, value]) => value !== undefined)

  if (provided.length === 0) {
    throw createError(422, 'At least one field must be provided for update')
  }

  const clearReservationOn429 = options.preserveFailureStampOnRateLimit !== true
  // Only supplied fields belong in SET. An explicit null clears a field, while omission preserves it.
  const setClauses = provided.map(([column], index) => `${column} = $${index + 1}`)
  const values: unknown[] = [
    ...provided.map(([, value]) => value),
    urlId,
    crawlId,
    clearReservationOn429,
  ]
  const urlIdParam = `$${values.length - 2}`
  const crawlIdParam = `$${values.length - 1}`
  const clear429Param = `$${values.length}`

  const { rows } = await write<Omit<CrawlBasic, '__entity_type'>>(
    `/* updateCrawl */
    WITH updated AS (
    UPDATE crawls
    SET ${setClauses.join(', ')}
    WHERE url_id = ${urlIdParam}
      AND id = ${crawlIdParam}
    RETURNING ${crawlBasicColumns}
    ), recorded_state AS (
      UPDATE url_crawl_states
      SET last_fetch_succeeded_at = CASE
            WHEN updated.network_error IS NULL
              AND (updated.response_status_code BETWEEN 200 AND 299 OR updated.response_status_code = 304)
              THEN GREATEST(url_crawl_states.last_fetch_succeeded_at, updated.completed_at)
            ELSE url_crawl_states.last_fetch_succeeded_at
          END,
          last_fetch_failed_at = CASE
            WHEN updated.network_error IS NULL
              AND (
                updated.response_status_code BETWEEN 200 AND 299
                OR updated.response_status_code = 304
                OR (updated.response_status_code = 429 AND ${clear429Param}::boolean)
              )
              THEN CASE
                WHEN url_crawl_states.last_fetch_failed_at IN (updated.created_at, updated.completed_at) THEN NULL
                ELSE url_crawl_states.last_fetch_failed_at
              END
            ELSE GREATEST(url_crawl_states.last_fetch_failed_at, updated.completed_at)
          END
      FROM updated
      WHERE url_crawl_states.url_id = updated.url_id
        AND updated.completed_at IS NOT NULL
        AND (
          (
            updated.network_error IS NULL
            AND (updated.response_status_code BETWEEN 200 AND 299 OR updated.response_status_code = 304)
            AND (
              url_crawl_states.last_fetch_succeeded_at IS NULL
              OR url_crawl_states.last_fetch_succeeded_at < updated.completed_at
              OR url_crawl_states.last_fetch_failed_at IN (updated.created_at, updated.completed_at)
            )
          )
          OR (
            updated.network_error IS NULL
            AND updated.response_status_code = 429
            AND ${clear429Param}::boolean
            AND url_crawl_states.last_fetch_failed_at IN (updated.created_at, updated.completed_at)
          )
          OR (
            (
              updated.network_error IS NOT NULL
              OR updated.response_status_code IS NULL
              OR (updated.response_status_code = 429 AND NOT ${clear429Param}::boolean)
              OR (
                NOT (updated.response_status_code BETWEEN 200 AND 299)
                AND updated.response_status_code NOT IN (301, 302, 303, 304, 307, 308, 429)
              )
            )
            AND (
              url_crawl_states.last_fetch_failed_at IS NULL
              OR url_crawl_states.last_fetch_failed_at < updated.completed_at
            )
          )
        )
    )
    SELECT ${crawlBasicColumns} FROM updated
  `,
    values,
    queryOptions,
  )

  if (rows.length === 0) {
    throw createError(404, `Crawl not found: ${urlId}, ${crawlId}`)
  }

  // Enqueue language detection whenever detector inputs are saved, including
  // clears. The detector writes a "none" result for empty input and deduplicates
  // via its input key, so re-enqueuing is safe. Wait for queue admission before
  // returning; detector execution remains asynchronous.
  if (hasLanguageDetectionInput(options)) {
    await enqueueLanguageDetection('crawl', crawlId).catch(onError)
  }

  return {
    __entity_type: 'crawl',
    ...rows[0],
  }
}

function hasLanguageDetectionInput(
  options: Pick<UpdateCrawlOptions, 'markdown' | 'title' | 'language'>,
): boolean {
  return (
    options.markdown !== undefined || options.title !== undefined || options.language !== undefined
  )
}
