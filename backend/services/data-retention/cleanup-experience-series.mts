import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import sql from 'sql-template-strings'
import type { DataRetentionLimits } from './config.mts'

/** Advance over live series as well as empty series, so a live prefix cannot starve the sweep. */
export async function cleanupExperienceSeries({ batchSize, maxBatches }: DataRetentionLimits) {
  let scanned = 0
  let deleted = 0
  for (let batch = 0; batch < maxBatches; batch++) {
    // no-mistakes-disable-next-line query-reached-per-item: each capped page commits its own progress before reading the next page.
    // oxlint-disable-next-line no-await-in-loop -- each page commits its cursor before the next reads it.
    const page = await cleanupPage(batchSize)
    scanned += page.scanned
    deleted += page.deleted
    if (page.scanned < batchSize) break
  }
  return { scanned, deleted }
}

async function cleanupPage(batchSize: number) {
  await using query = await beginTransaction()
  await query(sql`/* cleanupExperienceSeries.ensureCursor */
    INSERT INTO history_retention_cursors (cleanup_name)
    VALUES ('empty_experience_series') ON CONFLICT DO NOTHING
  `)
  const {
    rows: [checkpoint],
  } = await query<{ cursor_id: string | null; sweep_cutoff_id: string | null }>(sql`
    /* cleanupExperienceSeries.lockCursor */
    SELECT cursor_id, sweep_cutoff_id
    FROM history_retention_cursors
    WHERE cleanup_name = 'empty_experience_series'
    -- lock-reason: prevents: racing workers moving the same durable cleanup checkpoint backwards; writer: series cleanup.
    FOR NO KEY UPDATE
  `)
  const sweepEnd = checkpoint.sweep_cutoff_id ?? getMinUuidv7ForDate(new Date())
  const page = await cleanupExperienceSeriesPage({
    query,
    batchSize,
    afterId: checkpoint.cursor_id,
    sweepEnd,
  })
  await query(sql`/* cleanupExperienceSeries.checkpoint */
    UPDATE history_retention_cursors
    SET cursor_id = ${page.scanned === batchSize ? page.last_id : null},
      sweep_cutoff_id = ${page.scanned === batchSize ? sweepEnd : null},
      is_sweep_complete = ${page.scanned < batchSize}
    WHERE cleanup_name = 'empty_experience_series'
  `)
  await query.commit()
  return page
}

export async function cleanupExperienceSeriesPage({
  query,
  batchSize,
  afterId,
  sweepEnd,
}: {
  query: TransactionQuery
  batchSize: number
  afterId: string | null
  sweepEnd: string
}) {
  const {
    rows: [page],
  } = await query<{ scanned: number; deleted: number; last_id: string | null }>(sql`
    /* cleanupExperienceSeries.page */
    WITH candidates AS MATERIALIZED (
      SELECT series.id FROM experience_series series
      WHERE series.id > ${afterId ?? '00000000-0000-0000-0000-000000000000'}
        AND series.id < ${sweepEnd}
      ORDER BY series.id ASC NULLS LAST LIMIT ${batchSize}
    ), removed AS (
      DELETE FROM experience_series series USING candidates
      WHERE series.id = candidates.id AND NOT EXISTS (
        SELECT 1 FROM posts WHERE experience_series_id = series.id AND posts.id >= series.id
      )
      RETURNING series.id
    )
    SELECT (SELECT count(*)::int FROM candidates) AS scanned,
      (SELECT count(*)::int FROM removed) AS deleted,
      (SELECT id FROM candidates ORDER BY id DESC NULLS LAST LIMIT 1) AS last_id
  `)
  return page
}
