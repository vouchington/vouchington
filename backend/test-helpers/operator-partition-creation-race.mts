import { randomUUID } from 'node:crypto'
import {
  beginTransaction,
  write,
  type OwnedTransaction,
  type QueryExecutor,
} from '@data-stores/psql'
import sql from 'sql-template-strings'
import { onTestFinished } from 'vitest'
import { updatePostTitleMarkdown } from './entities/posts.mts'

export async function createOperatorPartitionRaceSchema() {
  const schema = `partition_race_${randomUUID().replaceAll('-', '')}`
  await write(`/* testPartitionRace:createSchema */ CREATE SCHEMA ${schema}`)
  onTestFinished(() =>
    write(`/* testPartitionRace:dropSchema */ DROP SCHEMA ${schema} CASCADE`).then(() => undefined),
  )
  return async function beginScopedTransaction() {
    const transaction = await beginTransaction()
    try {
      await transaction(
        `/* testPartitionRace:searchPath */ SET LOCAL search_path TO ${schema}, pg_catalog`,
      )
      return transaction
    } catch (err) {
      await transaction[Symbol.asyncDispose]()
      throw err
    }
  }
}

export async function createClassifierRangeRaceTables(query: OwnedTransaction) {
  await query.client.query(`
    CREATE TABLE topics (id uuid PRIMARY KEY, label text);
    CREATE TABLE classifier_decision_batch_candidates (
      batch_id uuid PRIMARY KEY
    ) PARTITION BY RANGE (batch_id);
    CREATE TABLE topic_classifier_results (
      batch_id uuid PRIMARY KEY,
      topic_id uuid NOT NULL REFERENCES topics(id),
      CONSTRAINT fk_topic_classifier_results__batch_candidate
        FOREIGN KEY (batch_id) REFERENCES classifier_decision_batch_candidates(batch_id)
    ) PARTITION BY RANGE (batch_id);
    CREATE TABLE story_classifier_results (
      batch_id uuid PRIMARY KEY,
      CONSTRAINT fk_story_classifier_results__batch_candidate
        FOREIGN KEY (batch_id) REFERENCES classifier_decision_batch_candidates(batch_id)
    ) PARTITION BY RANGE (batch_id);
    CREATE TABLE community_prompt_classifier_results (
      batch_id uuid PRIMARY KEY
    ) PARTITION BY RANGE (batch_id);
    CREATE TABLE classifier_decision_batch_candidates__default
      PARTITION OF classifier_decision_batch_candidates DEFAULT;
    CREATE TABLE topic_classifier_results__default PARTITION OF topic_classifier_results DEFAULT;
    CREATE TABLE story_classifier_results__default PARTITION OF story_classifier_results DEFAULT;
    CREATE TABLE community_prompt_classifier_results__default
      PARTITION OF community_prompt_classifier_results DEFAULT
  `)
}

export async function createExportRangeRaceTables(query: OwnedTransaction) {
  await query.client.query(`
    CREATE TABLE user_data_requests (LIKE public.user_data_requests INCLUDING ALL)
      PARTITION BY RANGE (id);
    CREATE TABLE user_data_requests__default PARTITION OF user_data_requests DEFAULT;
    CREATE TABLE user_data_request_attempts (LIKE public.user_data_request_attempts INCLUDING ALL)
      PARTITION BY RANGE (request_id);
    ALTER TABLE user_data_request_attempts
      ADD FOREIGN KEY (request_id) REFERENCES user_data_requests(id) ON DELETE CASCADE;
    CREATE TABLE user_data_request_attempts__default
      PARTITION OF user_data_request_attempts DEFAULT;
    CREATE TABLE active_user_data_request_claims (
      request_id uuid NOT NULL UNIQUE REFERENCES user_data_requests(id) ON DELETE CASCADE,
      user_id uuid NOT NULL,
      requested_by_id uuid NOT NULL,
      PRIMARY KEY (user_id, requested_by_id)
    );
    CREATE TRIGGER sync_active_claim AFTER INSERT OR UPDATE OF user_id, requested_by_id,
      completed_at, failed_at ON user_data_requests FOR EACH ROW
      EXECUTE FUNCTION public.fn_project_active_user_data_request_claim()
  `)
}

/** Run a committed producer step between two real statements of the operator transaction. */
export function beforePartitionStatement(
  query: QueryExecutor,
  marker: string,
  writeConcurrently: () => Promise<void>,
): QueryExecutor {
  let pending = true
  return (async (statement: string, values?: readonly unknown[]) => {
    if (pending && statement.includes(marker)) {
      pending = false
      await writeConcurrently()
    }
    return query(statement, values)
  }) as QueryExecutor
}

export async function readAttachedDefaults(query: QueryExecutor, parents: readonly string[]) {
  const { rows } = await query<{ name: string }>(
    `/* testPartitionRace:attachedDefaults */ SELECT parent.relname AS name
    FROM pg_partitioned_table catalog
    JOIN pg_class parent ON parent.oid = catalog.partrelid
    JOIN pg_inherits link ON link.inhparent = parent.oid AND link.inhrelid = catalog.partdefid
    WHERE parent.relnamespace = current_schema()::regnamespace AND parent.relname = ANY($1)
    ORDER BY parent.relname`,
    [parents],
  )
  return rows.map(row => row.name)
}

export async function updatePostWhileCheckingClearancePartition(
  postId: string,
  checkPartition: () => Promise<void>,
): Promise<string | undefined> {
  const title = 'Post edited during clearance partition check'
  await using writer = await beginTransaction()
  await updatePostTitleMarkdown(postId, title, 'Concurrent post edit.', { query: writer })
  await checkPartition()
  await writer.commit()
  const { rows } = await write<{ title: string }>(sql`
    /* updatePostWhileCheckingClearancePartition */
    SELECT title FROM posts WHERE id = ${postId}
  `)
  return rows[0]?.title
}
