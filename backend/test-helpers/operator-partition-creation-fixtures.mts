import type { OwnedTransaction, QueryExecutor } from '@data-stores/psql'

export async function createClassifierRangeRaceTables(query: OwnedTransaction, fromId: string) {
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
  await query(
    '/* testPartitionRace:insertTopic */ INSERT INTO topics (id, label) VALUES ($1, $2)',
    [fromId, 'before'],
  )
  await query(
    '/* testPartitionRace:insertCandidate */ INSERT INTO classifier_decision_batch_candidates (batch_id) VALUES ($1)',
    [fromId],
  )
  await query(
    '/* testPartitionRace:insertResult */ INSERT INTO topic_classifier_results (batch_id, topic_id) VALUES ($1, $1)',
    [fromId],
  )
}

export async function createExportRangeRaceTables(
  query: OwnedTransaction,
  fromId: string,
  userId = fromId,
) {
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
  await query(
    '/* testPartitionRace:insertRequest */ INSERT INTO user_data_requests (id, user_id, requested_by_id) VALUES ($1, $2, $2)',
    [fromId, userId],
  )
}

export async function startPartitionRaceExport(query: OwnedTransaction, requestId: string) {
  await createPartitionRaceExportUser(query, requestId)
  await query(
    `/* testPartitionRace:startExport */ UPDATE user_data_requests SET processing_attempt_id = id,
      processing_started_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [requestId],
  )
  await writePartitionRaceExportAttempt(query, requestId)
}

export async function createPartitionRaceExportUser(query: OwnedTransaction, requestId: string) {
  await query.client.query('CREATE TABLE users (id uuid PRIMARY KEY, deleted_at timestamptz)')
  await query('/* testPartitionRace:exportUser */ INSERT INTO users (id) VALUES ($1)', [requestId])
}

export async function readPartitionRaceExportLease(query: QueryExecutor, requestId: string) {
  const { rows } = await query<{ upload_lease_expires_at: Date | null }>(
    `/* testPartitionRace:readLease */ SELECT upload_lease_expires_at FROM user_data_request_attempts
     WHERE request_id = $1 AND processing_attempt_id = $1`,
    [requestId],
  )
  return rows[0]?.upload_lease_expires_at
}

export async function seedSupersededPartitionRaceRun(
  query: OwnedTransaction,
  batchId: string,
  batchCompleted: boolean,
) {
  await query.client.query(`
    CREATE TABLE classifier_decision_batches (id uuid PRIMARY KEY, completed_at timestamptz);
    CREATE TABLE classifier_runs (
      decision_batch_id uuid NOT NULL REFERENCES classifier_decision_batches(id),
      completed_at timestamptz,
      terminal_failed_at timestamptz,
      superseded_at timestamptz
    )
  `)
  await query(
    `/* testPartitionRace:batch */ INSERT INTO classifier_decision_batches (id, completed_at)
     VALUES ($1, CASE WHEN $2 THEN CURRENT_TIMESTAMP END)`,
    [batchId, batchCompleted],
  )
  await query(
    `/* testPartitionRace:supersededRun */ INSERT INTO classifier_runs (decision_batch_id, superseded_at)
     VALUES ($1, CURRENT_TIMESTAMP)`,
    [batchId],
  )
}

export async function editPartitionRaceTopic(query: QueryExecutor, fromId: string) {
  return query('/* testPartitionRace:updateTopic */ UPDATE topics SET label = $2 WHERE id = $1', [
    fromId,
    'during',
  ])
}

export async function completePartitionRaceClassifierRun(query: QueryExecutor, batchId: string) {
  await query(
    `/* testPartitionRace:completeRun */ UPDATE classifier_runs SET completed_at = CURRENT_TIMESTAMP
     WHERE decision_batch_id = $1`,
    [batchId],
  )
}

export async function readPartitionRaceClassifierRange(query: QueryExecutor, fromId: string) {
  const { rows } = await query(
    `
      /* testPartitionRace:readClassifierRange */ SELECT t.label, c.relname AS partition
      FROM topic_classifier_results result
      JOIN topics t ON t.id = result.topic_id
      JOIN pg_class c ON c.oid = result.tableoid
      WHERE result.batch_id = $1`,
    [fromId],
  )
  return rows
}

export async function invalidatePartitionRaceTopicReference(query: QueryExecutor, fromId: string) {
  return query(
    '/* testPartitionRace:checkTopicFk */ UPDATE topic_classifier_results SET topic_id = uuidv7() WHERE batch_id = $1',
    [fromId],
  )
}

export async function writePartitionRaceExportAttempt(query: QueryExecutor, fromId: string) {
  await query(`/* testPartitionRace:writerBudget */ SET LOCAL statement_timeout = '1000ms'`)
  await query(
    '/* testPartitionRace:updateRequest */ UPDATE user_data_requests SET processing_attempts = 1 WHERE id = $1',
    [fromId],
  )
  await query(
    `/* testPartitionRace:insertAttempt */ INSERT INTO user_data_request_attempts (request_id, processing_attempt_id)
            VALUES ($1, $1)`,
    [fromId],
  )
}

export async function readPartitionRaceExportRange(query: QueryExecutor, fromId: string) {
  const { rows } = await query(
    `
      /* testPartitionRace:readExportRange */ SELECT request.processing_attempts, attempt.processing_attempt_id, claim.request_id,
        child.relname AS partition
      FROM user_data_requests request
      JOIN user_data_request_attempts attempt ON attempt.request_id = request.id
      JOIN active_user_data_request_claims claim ON claim.request_id = request.id
      JOIN pg_class child ON child.oid = attempt.tableoid
      WHERE request.id = $1`,
    [fromId],
  )
  return rows
}

export async function invalidatePartitionRaceExportReference(query: QueryExecutor, fromId: string) {
  return query(
    '/* testPartitionRace:checkExportFk */ UPDATE user_data_request_attempts SET request_id = uuidv7() WHERE request_id = $1',
    [fromId],
  )
}

export function expectedClassifierDefaultStatements(tables: readonly string[]) {
  return tables.map(table => ({
    text: `/* createClassifierResultRange:newDefault */ CREATE TABLE ${table}__default PARTITION OF ${table} DEFAULT`,
    values: [],
  }))
}
