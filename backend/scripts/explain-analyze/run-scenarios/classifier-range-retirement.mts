import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { assertNoPendingClassifierWork } from '../../../data-stores/psql/migration-runner/classifier-partition-pending-work.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const COMPLETED_ROWS = 100_000
const FROM_ID = '01701000-0000-7000-8000-000000000000'
const TO_ID = '01701100-0000-7000-8000-000000000000'

export async function runClassifierRangeRetirementScenario(): Promise<void> {
  await using transaction = await beginTransaction()
  await seedCompletedClassifierRange(transaction)
  registerScenarioContract('classifier-range-retirement-completed', {
    allowEmptyResult: true,
    seededRows: {
      classifier_decision_batches: COMPLETED_ROWS,
      classifier_runs: COMPLETED_ROWS,
    },
    expectations: [
      { kind: 'maxProcessedRows', relation: 'classifier_decision_batches', max: 4 },
      { kind: 'maxProcessedRows', relation: 'classifier_runs', max: 4 },
    ],
  })
  await runAndCapture(
    'classifier-range-retirement-completed',
    () => assertNoPendingClassifierWork(transaction, FROM_ID, TO_ID),
    undefined,
    ['assertNoPendingClassifierWork:batches', 'assertNoPendingClassifierWork:runs'],
    { transaction },
  )
}

async function seedCompletedClassifierRange(query: TransactionQuery): Promise<void> {
  // Clone the canonical indexes without touching the shared seed or its relation statistics.
  await query(
    '/* seedClassifierRangeRetirement:statistics */ SET LOCAL default_statistics_target = 400',
  )
  await query(`/* seedClassifierRangeRetirement:batches */
    CREATE TEMP TABLE classifier_decision_batches (
      LIKE public.classifier_decision_batches INCLUDING DEFAULTS INCLUDING INDEXES
    ) ON COMMIT DROP`)
  await query(`/* seedClassifierRangeRetirement:runs */
    CREATE TEMP TABLE classifier_runs (
      LIKE public.classifier_runs INCLUDING DEFAULTS INCLUDING INDEXES
    ) ON COMMIT DROP`)
  await query(
    `/* seedClassifierRangeRetirement:completedBatches */
    INSERT INTO classifier_decision_batches (id, classifier_id, prompt_version_id, scope_category, completed_at)
    SELECT ('01701000-0000-7000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
      uuidv7(), uuidv7(), 'global', CURRENT_TIMESTAMP
    FROM generate_series(1, $1::int) AS n`,
    [COMPLETED_ROWS],
  )
  await query(`/* seedClassifierRangeRetirement:completedRuns */
    INSERT INTO classifier_runs (id, classifier_id, decision_batch_id, input_sha256,
      configuration_json, configuration_sha256, shared_actor_user_id, completed_at)
    SELECT uuidv7(), classifier_id, id, sha256(uuid_send(id)),
      '{}'::jsonb, sha256(convert_to('{}', 'UTF8')), uuidv7(), CURRENT_TIMESTAMP
    FROM classifier_decision_batches`)
  await query('/* analyzeClassifierRangeRetirement:batches */ ANALYZE classifier_decision_batches')
  await query('/* analyzeClassifierRangeRetirement:runs */ ANALYZE classifier_runs')
}
