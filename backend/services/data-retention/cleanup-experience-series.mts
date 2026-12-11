import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import sql from 'sql-template-strings'
import type { DataRetentionLimits } from './config.mts'

/** Advance over live series as well as empty series, so a live prefix cannot starve the sweep. */
export async function cleanupExperienceSeries({ batchSize, maxBatches }: DataRetentionLimits) {
  let scanned = 0
  let deleted = 0
  for (let batch = 0; batch < maxBatches; batch++) {
    // oxlint-disable-next-line no-await-in-loop -- each page commits its cursor before the next reads it.
    const page = await cleanupPage(batchSize) // no-mistakes-disable-line query-reached-per-item: each capped page commits its own progress before reading the next page.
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
  } = await query<{ scanned: number; empty_ids: string[]; last_id: string | null }>(sql`
    /* cleanupExperienceSeries.page */
    WITH candidates AS MATERIALIZED (
      SELECT series.id FROM experience_series series
      WHERE series.id > ${afterId ?? '00000000-0000-0000-0000-000000000000'}
        AND series.id < ${sweepEnd}
      ORDER BY series.id ASC NULLS LAST LIMIT ${batchSize}
    ), empty_series AS MATERIALIZED (
      SELECT id FROM candidates WHERE NOT EXISTS (
        SELECT 1 FROM posts
        WHERE experience_series_id = candidates.id AND posts.id >= candidates.id
      )
    ), remove_follows AS (
      DELETE FROM relation__user__follow__experience_series relation USING (
        SELECT edge.object_id, edge.subject_id
        FROM empty_series JOIN relation__user__follow__experience_series edge
          ON edge.object_id = empty_series.id
        ORDER BY edge.object_id, edge.subject_id LIMIT ${batchSize}
      ) batch WHERE relation.object_id = batch.object_id AND relation.subject_id = batch.subject_id
    ), remove_subscriptions AS (
      DELETE FROM relation__user__subscribe__experience_series relation USING (
        SELECT edge.object_id, edge.subject_id
        FROM empty_series JOIN relation__user__subscribe__experience_series edge
          ON edge.object_id = empty_series.id
        ORDER BY edge.object_id, edge.subject_id LIMIT ${batchSize}
      ) batch WHERE relation.object_id = batch.object_id AND relation.subject_id = batch.subject_id
    )
    SELECT (SELECT count(*)::int FROM candidates) AS scanned,
      ARRAY(SELECT id FROM empty_series) AS empty_ids,
      (SELECT id FROM candidates ORDER BY id DESC NULLS LAST LIMIT 1) AS last_id
  `)
  const deleted = page.empty_ids.length ? await removeDrainedSeries(query, page.empty_ids) : 0
  return { scanned: page.scanned, deleted, last_id: page.last_id }
}

async function removeDrainedSeries(query: TransactionQuery, emptyIds: string[]) {
  const { rows } = await query<{ id: string }>(sql`
    /* cleanupExperienceSeries.lockDrainedSeries */
    SELECT series.id FROM experience_series series
    WHERE series.id = ANY(${emptyIds}::uuid[])
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__follow__experience_series WHERE object_id = series.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__subscribe__experience_series WHERE object_id = series.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM posts WHERE experience_series_id = series.id AND posts.id >= series.id
      )
    ORDER BY series.id ASC NULLS LAST
    -- lock-reason: prevents: a concurrent foreign-key insert racing the final delete; writer: follow-ups and series bookmarks.
    FOR UPDATE OF series
  `)
  if (!rows.length) return 0
  // Take a fresh snapshot after acquiring the parent locks, including any writer we waited for.
  const { rowCount } = await query(sql`
    /* cleanupExperienceSeries.deleteDrainedSeries */
    DELETE FROM experience_series series
    WHERE series.id = ANY(${rows.map(row => row.id)}::uuid[])
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__follow__experience_series WHERE object_id = series.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__subscribe__experience_series WHERE object_id = series.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM posts WHERE experience_series_id = series.id AND posts.id >= series.id
      )
  `)
  return rowCount ?? 0
}
